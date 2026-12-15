package httpapi

import (
	"net/url"
	"slices"

	"github.com/gin-gonic/gin"
	"taotale/backend/internal/persistence"
	"taotale/backend/internal/persistence/queries"
	"taotale/backend/internal/tts"
)

func libraryFilters(query url.Values) (queries.BrowseLibraryParams, int32, bool) {
	var params queries.BrowseLibraryParams
	for key, values := range query {
		switch key {
		case "languageCode", "type", "readingStatus", "status", "difficulty", "sort", "favoritesOnly", "topics", "page", "pageSize", "q":
			if len(values) != 1 || (values[0] == "" && key != "q") {
				return params, 0, false
			}
		default:
			return params, 0, false
		}
	}
	page, pageOK := pageValue(query["page"], 1, 2147483647)
	size, sizeOK := pageValue(query["pageSize"], 8, 50)
	f, ok := itemFilters(query)
	kind, reading := query.Get("type"), query.Get("readingStatus")
	if kind == "" {
		kind = "all"
	}
	if reading == "" {
		reading = "all"
	}
	if !ok || !pageOK || !sizeOK || !tts.SupportsLanguage(query.Get("languageCode")) ||
		!slices.Contains([]string{"all", "series", "items"}, kind) ||
		!slices.Contains([]string{"all", "new", "in_progress", "completed"}, reading) {
		return params, 0, false
	}
	return queries.BrowseLibraryParams{
		LanguageCode: query.Get("languageCode"), ContentType: kind, Reading: reading,
		Pattern: f.TitlePattern, Status: f.Status, Difficulty: f.Difficulty, FavoritesOnly: f.FavoritesOnly,
		TopicIds: f.TopicIds, SortOrder: f.SortOrder, PageSize: size, PageOffset: (int64(page) - 1) * int64(size),
		IncludeMembers: kind == "items" || f.TitlePattern != "" || f.Status != "all" || f.Difficulty != "" ||
			f.FavoritesOnly || len(f.TopicIds) != 0 || reading != "all",
	}, page, true
}

func browseLibrary(store *persistence.Library) gin.HandlerFunc {
	return func(c *gin.Context) {
		query, err := url.ParseQuery(c.Request.URL.RawQuery)
		params, page, ok := libraryFilters(query)
		if err != nil || !ok {
			fail(c, 400, "VALIDATION_ERROR", "Choose one learning language and valid Library filters and paging values.")
			return
		}
		if !hasLibrary(c, store) {
			return
		}
		entries, total, err := store.Browse(c.Request.Context(), params)
		if err != nil {
			failLibrary(c, err)
			return
		}
		result := make([]gin.H, 0, len(entries))
		for _, entry := range entries {
			if entry.Series != nil {
				result = append(result, gin.H{"kind": "series", "series": seriesSummary(*entry.Series)})
			} else {
				result = append(result, gin.H{"kind": "item", "item": cardItem(*entry.Item)})
			}
		}
		c.JSON(200, gin.H{"entries": result, "total": total, "page": page, "pageSize": params.PageSize})
	}
}

func cardItem(r persistence.CardItem) gin.H {
	status := "draft"
	if r.PublishedAt.Valid {
		status = "published"
	}
	var parent gin.H
	if r.SeriesID.Valid {
		parent = gin.H{"id": r.SeriesID, "title": r.ParentTitle, "position": r.SeriesPosition, "version": r.ParentVersion}
	}
	return gin.H{"id": r.ID, "languageCode": r.LanguageCode, "title": r.Title, "description": r.Description,
		"coverImageId": r.CoverImageID, "difficulty": r.Difficulty, "isFavorite": r.IsFavorite, "topicIds": r.TopicIDs,
		"createdAt": r.CreatedAt, "updatedAt": r.UpdatedAt, "publishedAt": r.PublishedAt, "status": status,
		"readingStatus": r.ReadingStatus, "audioAssetId": r.ActiveAudioAssetID, "durationMs": r.DurationMs, "series": parent}
}
