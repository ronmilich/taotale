package httpapi

import (
	"net/url"
	"strings"
	"unicode/utf8"

	"github.com/gin-gonic/gin"
	"taotale/backend/internal/persistence"
	"taotale/backend/internal/persistence/queries"
	"taotale/backend/internal/tts"
)

const seriesPath = "/api/v1/series/:seriesId"

type seriesMetadata struct {
	Title        field[string]   `json:"title"`
	Description  field[string]   `json:"description"`
	CoverImageID field[string]   `json:"coverImageId"`
	TopicIDs     field[[]string] `json:"topicIds"`
}

func (m seriesMetadata) validate(c *gin.Context, create bool) (persistence.SeriesPatch, bool) {
	patch, message := (itemInput{Title: m.Title, Description: m.Description, CoverImageID: m.CoverImageID, TopicIDs: m.TopicIDs}).validate("")
	if (create || m.Title.Set) && strings.TrimSpace(defaultValue(m.Title.Value)) == "" {
		message = "Give the Series a title."
	}
	if !create && !m.Title.Set && !m.Description.Set && !m.CoverImageID.Set && !m.TopicIDs.Set {
		message = "Include at least one Series field."
	}
	if message != "" {
		fail(c, 400, "VALIDATION_ERROR", message)
		return persistence.SeriesPatch{}, false
	}
	return persistence.SeriesPatch{Title: patch.Title, Description: patch.Description, CoverImageID: patch.CoverImageID, TopicIDs: patch.TopicIDs}, true
}

func registerSeries(router *gin.Engine, store *persistence.Library) {
	router.GET("/api/v1/series", func(c *gin.Context) {
		query, err := url.ParseQuery(c.Request.URL.RawQuery)
		page, pok := pageValue(query["page"], 1, 2147483647)
		size, sok := pageValue(query["pageSize"], 8, 50)
		language, search := query.Get("languageCode"), query.Get("q")
		if err != nil || !pok || !sok || len(query["languageCode"]) != 1 || !tts.SupportsLanguage(language) || len(query["q"]) > 1 || !utf8.ValidString(search) || utf8.RuneCountInString(search) > 120 || strings.ContainsRune(search, 0) {
			fail(c, 400, "VALIDATION_ERROR", "Choose one learning language and valid search and paging values.")
			return
		}
		if !hasLibrary(c, store) {
			return
		}
		rows, total, err := store.ListSeries(c.Request.Context(), queries.PageSeriesParams{LanguageCode: language, Pattern: "%" + literalLike.Replace(search) + "%", PageSize: size, PageOffset: int64(page-1) * int64(size)})
		if err != nil {
			failLibrary(c, err)
			return
		}
		results := make([]gin.H, 0, len(rows))
		for _, r := range rows {
			results = append(results, gin.H{"id": r.ID, "title": r.Title, "languageCode": r.LanguageCode, "version": r.Version})
		}
		c.JSON(200, gin.H{"series": results, "total": total, "page": page, "pageSize": size})
	})
	router.POST("/api/v1/series", func(c *gin.Context) {
		var input struct {
			seriesMetadata
			Language string `json:"languageCode"`
		}
		if !DecodeJSON(c, &input) {
			return
		}
		if !tts.SupportsLanguage(input.Language) {
			fail(c, 400, "VALIDATION_ERROR", "Choose a supported learning language.")
			return
		}
		patch, ok := input.validate(c, true)
		if !ok || !hasLibrary(c, store) {
			return
		}
		detail, err := store.CreateSeries(c.Request.Context(), queries.CreateLibrarySeriesParams{
			LanguageCode: input.Language, Title: patch.Title.String, Description: defaultValue(patch.Description), CoverImageID: defaultValue(patch.CoverImageID),
		}, defaultValue(patch.TopicIDs))
		if err != nil {
			failLibrary(c, err)
			return
		}
		c.JSON(201, seriesSummary(detail))
	})
	router.GET(seriesPath, func(c *gin.Context) {
		id, ok := resourceID(c, "seriesId", "SERIES_NOT_FOUND")
		if !ok || !hasLibrary(c, store) {
			return
		}
		detail, err := store.GetSeries(c.Request.Context(), id)
		if err != nil {
			failLibrary(c, err)
			return
		}
		chapters := make([]gin.H, 0, len(detail.Chapters))
		for _, r := range detail.Chapters {
			status := "draft"
			if r.PublishedAt.Valid {
				status = "published"
			}
			chapters = append(chapters, gin.H{"itemId": r.ID, "position": r.SeriesPosition, "title": r.Title, "difficulty": r.Difficulty,
				"publicationStatus": status, "readingStatus": r.ReadingStatus, "durationMs": r.DurationMs, "isFavorite": r.IsFavorite})
		}
		c.JSON(200, gin.H{"series": seriesSummary(detail), "chapters": chapters})
	})
	router.PATCH(seriesPath, func(c *gin.Context) {
		id, ok := resourceID(c, "seriesId", "SERIES_NOT_FOUND")
		var input struct {
			seriesMetadata
			Version int32 `json:"expectedVersion"`
		}
		if !ok || !DecodeJSON(c, &input) {
			return
		}
		if input.Version < 1 {
			fail(c, 400, "VALIDATION_ERROR", "Send the current Series version.")
			return
		}
		patch, ok := input.validate(c, false)
		if !ok || !hasLibrary(c, store) {
			return
		}
		detail, err := store.UpdateSeries(c.Request.Context(), persistence.SeriesVersion{ID: id, Version: input.Version}, patch)
		if err != nil {
			failLibrary(c, err)
			return
		}
		c.JSON(200, seriesSummary(detail))
	})
	router.PUT(seriesPath+"/favorite", func(c *gin.Context) {
		id, ok := resourceID(c, "seriesId", "SERIES_NOT_FOUND")
		var input struct {
			Favorite *bool `json:"isFavorite"`
		}
		if !ok || !DecodeJSON(c, &input) {
			return
		}
		if input.Favorite == nil {
			fail(c, 400, "VALIDATION_ERROR", "Favorite must be a Boolean.")
			return
		}
		if !hasLibrary(c, store) {
			return
		}
		value, err := store.SetSeriesFavorite(c.Request.Context(), id, *input.Favorite)
		if err != nil {
			failLibrary(c, err)
			return
		}
		c.JSON(200, gin.H{"isFavorite": value})
	})
	router.DELETE(seriesPath, func(c *gin.Context) {
		id, ok := resourceID(c, "seriesId", "SERIES_NOT_FOUND")
		if !ok {
			return
		}
		query, err := url.ParseQuery(c.Request.URL.RawQuery)
		version, valid := pageValue(query["expectedVersion"], 0, 2147483647)
		if err != nil || !valid || version < 1 {
			fail(c, 400, "VALIDATION_ERROR", "Confirm the current Series version.")
			return
		}
		if hasLibrary(c, store) {
			writeDeletion(c, store.DeleteSeries(c.Request.Context(), persistence.SeriesVersion{ID: id, Version: version}))
		}
	})
	router.POST(seriesPath+"/items", changeOrder(store, false))
	router.PUT(seriesPath+"/order", changeOrder(store, true))
	router.PUT("/api/v1/items/:itemId/series", setItemSeries(store))
}

func seriesSummary(d persistence.SeriesDetail) gin.H {
	topics := make([]topic, 0, len(d.Topics))
	for _, r := range d.Topics {
		topics = append(topics, topicResponse(queries.ListTopicsRow{
			ID: r.ID, Name: r.Name, SystemKey: r.SystemKey, LightBackground: r.LightBackground, LightText: r.LightText,
			DarkBackground: r.DarkBackground, DarkText: r.DarkText, UsageCount: r.UsageCount, VocabularyUsageCount: r.VocabularyUsageCount,
		}))
	}
	stats := d.Statistics()
	return gin.H{"id": d.ID, "title": d.Title, "description": d.Description, "languageCode": d.LanguageCode, "version": d.Version,
		"isFavorite": d.IsFavorite, "coverImageId": d.CoverImageID, "createdAt": d.CreatedAt, "updatedAt": d.UpdatedAt, "topics": topics,
		"itemCount": len(d.Chapters), "publishedItemCount": stats.Published, "draftItemCount": len(d.Chapters) - stats.Published, "completedItemCount": stats.Completed,
		"inProgressItemCount": stats.InProgress, "newItemCount": stats.New, "completionPercentage": stats.Percentage, "totalDurationMs": stats.DurationMs,
		"durationIncomplete": stats.DurationIncomplete, "difficultyRange": stats.Difficulty, "readingStatus": stats.Status, "suggestedItemId": stats.SuggestedID}
}
