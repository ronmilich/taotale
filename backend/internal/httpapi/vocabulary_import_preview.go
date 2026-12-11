package httpapi

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"unicode/utf8"

	"github.com/gin-gonic/gin"
	"taotale/backend/internal/persistence"
	"taotale/backend/internal/tts"
)

type importPreviewDuplicate struct {
	Entry         vocabularyResponse `json:"entry"`
	MetadataToken string             `json:"metadataToken"`
}

type importPreviewRow struct {
	RowID             int                     `json:"rowId"`
	Classification    string                  `json:"classification"`
	NormalizedWordKey string                  `json:"normalizedWordKey,omitempty"`
	Duplicate         *importPreviewDuplicate `json:"duplicate,omitempty"`
	CollisionGroup    string                  `json:"collisionGroup,omitempty"`
	Issues            []importIssue           `json:"issues"`
	SelectedByDefault bool                    `json:"selectedByDefault"`
}

type importPreviewCounts struct {
	New               int `json:"new"`
	Duplicate         int `json:"duplicate"`
	InternalDuplicate int `json:"internalDuplicate"`
	Invalid           int `json:"invalid"`
}

type importPreview struct {
	LanguageCode string              `json:"languageCode"`
	Total        int                 `json:"total"`
	Counts       importPreviewCounts `json:"counts"`
	Rows         []importPreviewRow  `json:"rows"`
}

func previewVocabularyImport(c *gin.Context, store *persistence.Library) {
	body, ok := readJSONBody(c)
	if !ok {
		return
	}
	language, entries, issue := parseImportPreview(body)
	if issue != nil {
		failImportPreview(c, *issue)
		return
	}
	rawRows, err := importArrayRows(entries)
	switch {
	case errors.Is(err, errImportArraySize):
		fail(c, http.StatusRequestEntityTooLarge, "PAYLOAD_TOO_LARGE", err.Error())
		return
	case errors.Is(err, errImportRowCount):
		failImportPreview(c, importIssue{"/entries", "ROW_LIMIT", err.Error()})
		return
	case err != nil:
		failImportPreview(c, importIssue{"/entries", "INVALID_TYPE", "Send a vocabulary array."})
		return
	}
	if !hasLibrary(c, store) {
		return
	}

	result := importPreview{LanguageCode: language, Total: len(rawRows), Rows: make([]importPreviewRow, len(rawRows))}
	occurrences := make(map[string]int, len(rawRows))
	keys := make([]string, 0, len(rawRows))
	for id, raw := range rawRows {
		content, issues := decodeImportEntry(raw)
		// Valid identity is useful even when a metadata field makes the row invalid.
		_, key, valid := vocabularyWord(defaultValue(content.Word.Value))
		row := importPreviewRow{RowID: id, Issues: append([]importIssue{}, issues...)}
		if valid {
			row.NormalizedWordKey = key
			if occurrences[key] == 0 {
				keys = append(keys, key)
			}
			occurrences[key]++
		}
		result.Rows[id] = row
	}

	existing, err := store.PreviewVocabulary(c.Request.Context(), language, keys)
	if errors.Is(err, persistence.ErrUnsupportedLanguage) {
		failImportPreview(c, unsupportedImportLanguage())
		return
	}
	if err != nil {
		failLibrary(c, err)
		return
	}
	duplicates := make(map[string]*importPreviewDuplicate, len(existing))
	for _, entry := range existing {
		duplicates[entry.NormalizedWordKey] = &importPreviewDuplicate{vocabularyDTO(entry), persistence.ImportMetadataToken(entry.VocabularyEntry)}
	}
	classifyImportPreview(&result, occurrences, duplicates)
	c.Header("Cache-Control", "no-store")
	c.JSON(http.StatusOK, result)
}

func classifyImportPreview(result *importPreview, occurrences map[string]int, duplicates map[string]*importPreviewDuplicate) {
	validSeen := make(map[string]bool, len(occurrences))
	for i := range result.Rows {
		row := &result.Rows[i]
		key := row.NormalizedWordKey
		row.Duplicate = duplicates[key]
		if occurrences[key] > 1 {
			row.CollisionGroup = key
		}
		if len(row.Issues) != 0 {
			row.Classification = "INVALID"
			result.Counts.Invalid++
			continue
		}
		switch {
		case validSeen[key]:
			row.Classification = "INTERNAL_DUPLICATE"
			result.Counts.InternalDuplicate++
		case row.Duplicate != nil:
			row.Classification = "DUPLICATE"
			result.Counts.Duplicate++
		default:
			row.Classification = "NEW"
			row.SelectedByDefault = true
			result.Counts.New++
		}
		validSeen[key] = true
	}
}

func parseImportPreview(body []byte) (language string, entries json.RawMessage, issue *importIssue) {
	if !utf8.Valid(body) {
		return "", nil, &importIssue{"", "INVALID_VALUE", "Send valid UTF-8 JSON."}
	}
	// Unmarshal checks the entire document and supplies a syntax offset.
	var envelope json.RawMessage
	if err := json.Unmarshal(body, &envelope); err != nil {
		message := "Send valid JSON."
		var syntax *json.SyntaxError
		if errors.As(err, &syntax) {
			offset := min(max(0, int(syntax.Offset)-1), len(body))
			prefix := body[:offset]
			line := bytes.Count(prefix, []byte("\n")) + 1
			column := utf8.RuneCount(prefix[bytes.LastIndexByte(prefix, '\n')+1:]) + 1
			message = fmt.Sprintf("Invalid JSON near line %d, column %d.", line, column)
		}
		return "", nil, &importIssue{"", "INVALID_VALUE", message}
	}
	if !validUnicodeEscapes(envelope) {
		return "", nil, &importIssue{"", "INVALID_VALUE", "Send valid Unicode escapes."}
	}
	d := json.NewDecoder(bytes.NewReader(envelope))
	if token, _ := d.Token(); token != json.Delim('{') {
		return "", nil, &importIssue{"", "INVALID_TYPE", "Send an object with languageCode and entries."}
	}
	seen := make(map[string]bool, 2)
	for d.More() {
		token, _ := d.Token()
		name := token.(string) // The validated object has string property names.
		path := importFieldPath(name)
		if seen[name] {
			return "", nil, &importIssue{path, "DUPLICATE_FIELD", "Supply each property once."}
		}
		seen[name] = true
		switch name {
		case "languageCode":
			if err := d.Decode(&language); err != nil || !tts.SupportsLanguage(language) {
				issue := unsupportedImportLanguage()
				return "", nil, &issue
			}
		case "entries":
			if err := d.Decode(&entries); err != nil {
				return "", nil, &importIssue{path, "INVALID_TYPE", "Send a vocabulary array."}
			}
		default:
			return "", nil, &importIssue{path, "UNKNOWN_FIELD", "Use only languageCode and entries in the preview request."}
		}
	}
	for _, name := range []string{"languageCode", "entries"} {
		if !seen[name] {
			return "", nil, &importIssue{"/" + name, "REQUIRED", "Supply " + name + "."}
		}
	}
	return language, entries, nil
}

func unsupportedImportLanguage() importIssue {
	return importIssue{"/languageCode", "INVALID_LANGUAGE", "Choose an enabled learning language."}
}

func failImportPreview(c *gin.Context, issue importIssue) {
	failDetails(c, http.StatusBadRequest, "VALIDATION_ERROR", issue.Message, gin.H{"issues": []importIssue{issue}})
}
