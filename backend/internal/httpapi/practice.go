package httpapi

import (
	"bytes"
	"encoding/json"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/jackc/pgx/v5/pgtype"
	"taotale/backend/internal/persistence"
	"taotale/backend/internal/practice"
	"taotale/backend/internal/tts"
)

func practiceSummary(c *gin.Context, store *persistence.Library) {
	query, ok := vocabularyLanguageQuery(c)
	if !ok {
		return
	}
	config := practice.DefaultConfig(query.Get("languageCode"), practice.Daily)
	config.Direction = query.Get("direction")
	if len(query["direction"]) != 1 || !config.Valid() {
		fail(c, 400, "VALIDATION_ERROR", "Choose one practice direction.")
		return
	}
	if !hasLibrary(c, store) {
		return
	}
	summary, err := store.DailyPracticeSummary(c.Request.Context(), config, time.Now().UTC().Truncate(time.Microsecond))
	if err != nil {
		failLibrary(c, err)
		return
	}
	c.JSON(200, gin.H{"usableEntries": summary.UsableEntries, "dueCards": summary.DueCards, "eligibleNewCards": summary.EligibleNewCards,
		"remainingAllowance": summary.RemainingAllowance, "unfinishedSession": practiceSummaryDTO(summary.Unfinished)})
}

type practiceFilters struct {
	Status          field[string]   `json:"status"`
	TopicIDs        field[[]string] `json:"topicIds"`
	LibraryItemIDs  field[[]string] `json:"libraryItemIds"`
	MinimumFailures field[int]      `json:"minimumPreviousFailures"`
}

type practiceConfigInput struct {
	Language  string          `json:"languageCode"`
	Direction string          `json:"direction"`
	Workflow  string          `json:"workflow"`
	Size      string          `json:"size"`
	Filters   json.RawMessage `json:"filters"`
}

func (input practiceConfigInput) config() (practice.Config, bool) {
	config := practice.DefaultConfig(input.Language, input.Workflow)
	config.Direction, config.Size = input.Direction, input.Size
	if !tts.SupportsLanguage(input.Language) {
		return config, false
	}
	if input.Workflow == practice.Daily {
		return config, input.Filters == nil && config.Valid()
	}
	var f practiceFilters
	if input.Filters != nil {
		decoder := json.NewDecoder(bytes.NewReader(input.Filters))
		decoder.DisallowUnknownFields()
		if bytes.Equal(input.Filters, []byte("null")) || decoder.Decode(&f) != nil {
			return config, false
		}
	}
	if f.Status.Set {
		config.Status = defaultValue(f.Status.Value)
	}
	if f.MinimumFailures.Set {
		config.MinimumFailures = defaultValue(f.MinimumFailures.Value)
		if config.MinimumFailures < 1 {
			return config, false
		}
	}
	var topicsOK, itemsOK bool
	config.Topics, topicsOK = practiceIDs(f.TopicIDs)
	config.Items, itemsOK = practiceIDs(f.LibraryItemIDs)
	return config, topicsOK && itemsOK && config.Valid()
}

func practiceIDs(f field[[]string]) ([]pgtype.UUID, bool) {
	if f.Value == nil {
		return nil, !f.Set
	}
	return vocabularyIDs(*f.Value, 0, len(*f.Value))
}

func practicePreview(c *gin.Context, store *persistence.Library) {
	var input practiceConfigInput
	if !DecodeJSON(c, &input) {
		return
	}
	config, ok := input.config()
	if !ok || input.Workflow != practice.Custom {
		fail(c, 400, "VALIDATION_ERROR", "Choose a supported language, direction, size and valid Custom filters.")
		return
	}
	if !hasLibrary(c, store) {
		return
	}
	preview, err := store.PreviewPractice(c.Request.Context(), config)
	if err != nil {
		failLibrary(c, err)
		return
	}
	c.JSON(200, preview)
}
