package httpapi

import (
	"encoding/json/jsontext"
	"encoding/json/v2"
	"errors"
	"fmt"
	"slices"
	"strconv"
	"strings"

	"github.com/gin-gonic/gin"
	"github.com/jackc/pgx/v5/pgtype"
	"taotale/backend/internal/contentimport"
	"taotale/backend/internal/persistence"
	"taotale/backend/internal/persistence/queries"
	"taotale/backend/internal/tts"
)

const libraryImportBytes = 1_000_000

type importMetadata struct {
	Title       string          `json:"title"`
	Language    field[string]   `json:"languageCode"`
	Description *string         `json:"description"`
	Topics      field[[]string] `json:"topics"`
	Favorite    field[bool]     `json:"isFavorite"`
}

type importItem struct {
	importMetadata
	Text       string  `json:"text"`
	Difficulty *string `json:"difficulty"`
	Notes      *string `json:"notes"`
}

type importSeries struct {
	importMetadata
	Items []importItem `json:"items"`
}

func importLibrary(c *gin.Context, store *persistence.Library) {
	key, ok := generationKey(c)
	if !ok {
		return
	}
	body, ok := readJSONBody(c)
	if !ok {
		return
	}
	batch, issue := decodeLibraryImport(body)
	if issue != nil {
		failDetails(c, 400, "VALIDATION_ERROR", issue.Message, gin.H{"fields": []importIssue{*issue}})
		return
	}
	if !hasLibrary(c, store) {
		return
	}
	result, err := batch.Save(c.Request.Context(), store, key, body, topicPresets["iris"])
	if disabled, ok := errors.AsType[*contentimport.DisabledLanguage](err); ok {
		failDetails(c, 400, "VALIDATION_ERROR", disabled.Error(), gin.H{"fields": []importIssue{{disabled.Path, "invalid_value", disabled.Error()}}})
		return
	}
	if err != nil {
		failLibrary(c, err)
		return
	}
	c.JSON(200, result)
}

func jsonFieldPath(pointer jsontext.Pointer) string {
	var path strings.Builder
	for name := range pointer.Tokens() {
		if _, err := strconv.Atoi(name); err == nil {
			path.WriteString("[" + name + "]")
		} else {
			if path.Len() > 0 {
				path.WriteByte('.')
			}
			path.WriteString(name)
		}
	}
	if path.Len() == 0 {
		return "$"
	}
	return path.String()
}

func decodeLibraryImport(body []byte) (contentimport.Batch, *importIssue) {
	var input struct {
		Items  []importItem   `json:"items"`
		Series []importSeries `json:"series"`
	}
	var batch contentimport.Batch
	// v2 rejects duplicate keys, case variants, invalid UTF-8 and unpaired surrogates.
	if err := json.Unmarshal(body, &input, json.RejectUnknownMembers(true)); err != nil {
		if syntax, ok := errors.AsType[*jsontext.SyntacticError](err); ok {
			return batch, &importIssue{jsonFieldPath(syntax.JSONPointer), "invalid_json", fmt.Sprintf("Check UTF-8, escapes, duplicate keys and JSON syntax near byte %d.", syntax.ByteOffset+1)}
		}
		if field, ok := errors.AsType[*json.SemanticError](err); ok {
			path := jsonFieldPath(field.JSONPointer)
			if errors.Is(err, json.ErrUnknownName) {
				return batch, &importIssue{path, "unknown_field", "Remove this unsupported field."}
			}
			return batch, &importIssue{path, "invalid_type", "Use the JSON type shown in the format example."}
		}
		return batch, &importIssue{"$", "invalid_json", "Send one valid UTF-8 JSON object."}
	}
	if input.Items == nil {
		return batch, missingArray("items")
	}
	if input.Series == nil {
		return batch, missingArray("series")
	}
	batch.Topics = make(map[string]string)
	var issue *importIssue
	batch.Items, issue = importDrafts(input.Items, "items", "", batch.Topics)
	if issue != nil {
		return batch, issue
	}
	for i, s := range input.Series {
		path := fmt.Sprintf("series[%d]", i)
		if s.Items == nil {
			return batch, missingArray(path + ".items")
		}
		language, keys, issue := s.validate(path, "", batch.Topics)
		if issue != nil {
			return batch, issue
		}
		items, issue := importDrafts(s.Items, path+".items", language, batch.Topics)
		if issue != nil {
			return batch, issue
		}
		batch.Series = append(batch.Series, contentimport.Series{
			Params:    queries.CreateLibrarySeriesParams{Title: s.Title, LanguageCode: language, Description: importText(s.Description), IsFavorite: defaultValue(s.Favorite.Value)},
			TopicKeys: keys, Items: items,
		})
	}
	return batch, nil
}

func missingArray(path string) *importIssue {
	return &importIssue{path, "required", "Include an array. Use [] if empty."}
}

func importText(value *string) pgtype.Text {
	return pgtype.Text{String: defaultValue(value), Valid: value != nil}
}

func (m importMetadata) validate(path, parent string, topics map[string]string) (string, []string, *importIssue) {
	language := parent
	if m.Language.Set {
		language = defaultValue(m.Language.Value)
	}
	switch {
	case !tts.SupportsLanguage(language):
		return "", nil, &importIssue{path + ".languageCode", "invalid_value", "Use zh-CN or ko-KR."}
	case parent != "" && parent != language:
		return "", nil, &importIssue{path + ".languageCode", "invalid_value", "Match the Series language or omit the chapter language."}
	case strings.TrimSpace(m.Title) == "" || !validMetadata(m.Title, 120):
		return "", nil, &importIssue{path + ".title", "invalid_value", "Give a nonblank title of at most 120 characters."}
	case m.Description != nil && !validMetadata(*m.Description, 1000):
		return "", nil, &importIssue{path + ".description", "invalid_value", "Use at most 1,000 characters."}
	case m.Favorite.Set && m.Favorite.Value == nil:
		return "", nil, &importIssue{path + ".isFavorite", "invalid_type", "Use true or false."}
	case m.Topics.Set && m.Topics.Value == nil:
		return "", nil, missingArray(path + ".topics")
	}
	var keys []string
	for i, raw := range defaultValue(m.Topics.Value) {
		name := strings.TrimSpace(raw)
		if !validTopicName(name) {
			return "", nil, &importIssue{fmt.Sprintf("%s.topics[%d]", path, i), "invalid_value", "Use a Topic name of 1–40 characters."}
		}
		key := persistence.TopicKey(name)
		if slices.Contains(keys, key) {
			continue
		}
		if len(keys) == 10 {
			return "", nil, &importIssue{path + ".topics", "invalid_value", "Use at most 10 distinct Topics."}
		}
		if _, seen := topics[key]; !seen {
			topics[key] = name
		}
		keys = append(keys, key)
	}
	return language, keys, nil
}

func importDrafts(input []importItem, path, parent string, topics map[string]string) ([]contentimport.Item, *importIssue) {
	var items []contentimport.Item
	for i, row := range input {
		base := fmt.Sprintf("%s[%d]", path, i)
		language, keys, issue := row.validate(base, parent, topics)
		if issue != nil {
			return nil, issue
		}
		switch {
		case strings.TrimSpace(row.Text) == "" || !validSource(row.Text):
			return nil, &importIssue{base + ".text", "invalid_value", "Supply nonblank text of at most 1,500 UTF-16 units."}
		case row.Difficulty != nil && !validDifficulty(*row.Difficulty):
			return nil, &importIssue{base + ".difficulty", "invalid_value", "Expected beginner, intermediate or advanced."}
		case row.Notes != nil && !validMetadata(*row.Notes, 5000):
			return nil, &importIssue{base + ".notes", "invalid_value", "Use at most 5,000 characters."}
		}
		items = append(items, contentimport.Item{Params: queries.AddItemParams{
			Title: importText(&row.Title), LanguageCode: language, SourceText: row.Text, Description: importText(row.Description),
			Difficulty: importText(row.Difficulty), Notes: importText(row.Notes), IsFavorite: defaultValue(row.Favorite.Value),
		}, TopicKeys: keys})
	}
	return items, nil
}
