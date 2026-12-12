package httpapi

import (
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
	var unfinished gin.H
	if s := summary.Unfinished; s != nil {
		unfinished = gin.H{"sessionId": s.ID, "languageCode": s.LanguageCode, "workflow": s.Workflow, "direction": s.Direction,
			"status": s.Status, "version": s.Version, "controllerEpoch": s.ControllerEpoch,
			"progress": gin.H{"initialSize": s.InitialSize, "ratedInitial": s.RatedInitial, "ratedRetries": s.RatedRetries,
				"pendingRetries": s.PendingRetries, "excludedInitial": s.ExcludedInitial, "excludedRetries": s.ExcludedRetries}}
	}
	c.JSON(200, gin.H{"usableEntries": summary.UsableEntries, "dueCards": summary.DueCards, "eligibleNewCards": summary.EligibleNewCards,
		"remainingAllowance": summary.RemainingAllowance, "unfinishedSession": unfinished})
}

type practiceFilters struct {
	Status          field[string]   `json:"status"`
	TopicIDs        field[[]string] `json:"topicIds"`
	LibraryItemIDs  field[[]string] `json:"libraryItemIds"`
	MinimumFailures field[int]      `json:"minimumPreviousFailures"`
}

type practicePreviewInput struct {
	Language  string           `json:"languageCode"`
	Direction string           `json:"direction"`
	Workflow  string           `json:"workflow"`
	Size      string           `json:"size"`
	Filters   *practiceFilters `json:"filters"`
}

func (input practicePreviewInput) config() (practice.Config, bool) {
	config := practice.DefaultConfig(input.Language, input.Workflow)
	config.Direction, config.Size = input.Direction, input.Size
	f := input.Filters
	if input.Workflow != practice.Custom || !tts.SupportsLanguage(input.Language) || f == nil {
		return config, false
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
	input := practicePreviewInput{Filters: &practiceFilters{}}
	if !DecodeJSON(c, &input) {
		return
	}
	config, ok := input.config()
	if !ok {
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
