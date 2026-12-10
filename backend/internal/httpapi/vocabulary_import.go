package httpapi

import (
	"bytes"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"strings"
	"unicode/utf8"

	"taotale/backend/internal/persistence/queries"
)

const (
	importEntryLimit    = 500
	importArrayBytes    = 1_000_000
	importEnvelopeBytes = 1_250_000
)

var (
	errImportArraySize = errors.New("vocabulary array exceeds 1,000,000 UTF-8 bytes")
	errImportRowCount  = errors.New("send between 1 and 500 vocabulary rows")
	errImportArray     = errors.New("send one valid UTF-8 JSON array")
)

type importIssue struct {
	Path    string `json:"path"`
	Code    string `json:"code"`
	Message string `json:"message"`
}

func importFieldPath(name string) string {
	return "/" + strings.ReplaceAll(strings.ReplaceAll(name, "~", "~0"), "/", "~1")
}

// Keep the entry tokens intact until the byte budget is checked. Pointer
// row IDs distinguish the valid first index from an omitted index.
type importSelection struct {
	RowID          *int            `json:"rowId"`
	Entry          json.RawMessage `json:"entry"`
	ExpectedAction string          `json:"expectedAction"`
	ExpectedID     string          `json:"expectedId,omitempty"`
	MetadataToken  string          `json:"metadataToken,omitempty"`
}

func importSelectionBudget(rows []importSelection) error {
	if len(rows) == 0 || len(rows) > importEntryLimit {
		return errImportRowCount
	}
	size := 2 + len(rows) - 1 // brackets and commas in the reconstructed array
	for _, row := range rows {
		size += len(row.Entry)
	}
	if size > importArrayBytes {
		return errImportArraySize
	}
	return nil
}

// A snapshot binds exactly the displayed identity and editable metadata.
// The tuple contains only strings and nullable strings, so encoding cannot fail.
func importMetadataToken(row queries.VocabularyEntry) string {
	data, _ := json.Marshal([...]any{
		"v1", row.UserID.String(), row.LanguageCode, row.ID.String(), row.NormalizedWordKey,
		row.Word, row.Reading, row.Meaning, row.Note,
	})
	sum := sha256.Sum256(data)
	return hex.EncodeToString(sum[:])
}

// Input is one of the raw values returned by importArrayRows or by the
// validated confirm envelope. Decode names exactly (Go struct decoding folds
// case) and report ambiguous duplicate properties before producing a patch.
func decodeImportEntry(raw json.RawMessage) (vocabularyContent, []importIssue) {
	var entry vocabularyContent
	var issues []importIssue
	d := json.NewDecoder(bytes.NewReader(raw))
	if token, _ := d.Token(); token != json.Delim('{') {
		return entry, []importIssue{{"", "INVALID_TYPE", "Send a vocabulary object."}}
	}
	seen := map[string]bool{}
	for d.More() {
		nameToken, err := d.Token()
		name, ok := nameToken.(string)
		var value json.RawMessage
		if err != nil || !ok || d.Decode(&value) != nil {
			return entry, []importIssue{{"", "INVALID_VALUE", "Send one valid JSON object."}}
		}
		path := importFieldPath(name)
		if seen[name] {
			issues = append(issues, importIssue{path, "DUPLICATE_FIELD", "Supply each property once."})
			continue
		}
		seen[name] = true
		var target *field[string]
		switch name {
		case "word":
			target = &entry.Word
		case "reading":
			target = &entry.Reading
		case "meaning":
			target = &entry.Meaning
		case "note":
			target = &entry.Note
		default:
			issues = append(issues, importIssue{path, "UNKNOWN_FIELD", "Remove this unsupported property and review the row again."})
			continue
		}
		if err := json.Unmarshal(value, target); err != nil {
			issues = append(issues, importIssue{path, "INVALID_TYPE", "Expected a string or null."})
		} else if name == "word" && target.Value == nil {
			issues = append(issues, importIssue{path, "INVALID_TYPE", "Expected a word or phrase as a string."})
		}
	}
	for _, issue := range issues {
		if issue.Path == "/word" {
			entry.Word = field[string]{}
			break
		}
	}
	if !seen["word"] {
		issues = append(issues, importIssue{"/word", "REQUIRED", "Supply a word or phrase."})
	}
	if len(issues) == 0 {
		_, issue := entry.validatedContent()
		if issue != nil {
			issues = append(issues, *issue)
		}
	}
	return entry, issues
}

// Keep each value intact, including non-objects. Preview classifies those as
// invalid rows and the user can still confirm a valid subset.
func importArrayRows(raw json.RawMessage) ([]json.RawMessage, error) {
	if len(raw) > importArrayBytes {
		return nil, errImportArraySize
	}
	if !utf8.Valid(raw) || !json.Valid(raw) || !validUnicodeEscapes(raw) {
		return nil, errImportArray
	}
	decoder := json.NewDecoder(bytes.NewReader(raw))
	if token, _ := decoder.Token(); token != json.Delim('[') {
		return nil, errImportArray
	}
	var rows []json.RawMessage
	for decoder.More() {
		if len(rows) == importEntryLimit {
			return nil, errImportRowCount
		}
		var row json.RawMessage
		if err := decoder.Decode(&row); err != nil {
			return nil, err
		}
		rows = append(rows, row)
	}
	if len(rows) == 0 {
		return nil, errImportRowCount
	}
	return rows, nil
}
