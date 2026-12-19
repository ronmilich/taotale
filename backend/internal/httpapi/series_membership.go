package httpapi

import (
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/url"

	"github.com/gin-gonic/gin"
	"github.com/jackc/pgx/v5/pgtype"
	"taotale/backend/internal/persistence"
)

// Preflight only larger or chunked lists. The count bounds resource use,
// never authorizes a change. The transaction checks membership again.
func libraryJSONLimit(store *persistence.Library) gin.HandlerFunc {
	return func(c *gin.Context) {
		path := c.FullPath()
		size := c.Request.ContentLength
		if store == nil || (path != seriesPath+"/order" && path != seriesPath+"/items") || (size >= 0 && size <= MaxJSONBytes) || !isJSON(c.GetHeader("Content-Type")) {
			limitJSON(c)
			return
		}
		id, ok := resourceID(c, "seriesId", "SERIES_NOT_FOUND")
		if !ok {
			return
		}
		count, err := store.SeriesRequestCount(c.Request.Context(), id, path == seriesPath+"/order")
		if err != nil {
			failLibrary(c, err)
			return
		}
		limit := max(MaxJSONBytes, 128+40*count)
		if size > limit {
			failJSONLimit(c, limit)
			return
		}
		c.Set("seriesRequestLimit", limit)
		c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, limit)
		c.Next()
	}
}

func decodeOrder(d *json.Decoder, name string, limit int64) (int32, []pgtype.UUID, error) {
	var version int32
	var ids []pgtype.UUID
	invalid := persistence.ErrInvalidSeries
	if token, err := d.Token(); err != nil {
		return 0, nil, err
	} else if token != json.Delim('{') {
		return 0, nil, invalid
	}
	for d.More() {
		key, err := d.Token()
		if err != nil {
			return 0, nil, err
		}
		switch key {
		case "expectedVersion":
			if version != 0 {
				return 0, nil, invalid
			}
			if err := d.Decode(&version); err != nil {
				return 0, nil, err
			}
			if version < 1 {
				return 0, nil, invalid
			}
		case name:
			if ids != nil {
				return 0, nil, invalid
			}
			if token, err := d.Token(); err != nil {
				return 0, nil, err
			} else if token != json.Delim('[') {
				return 0, nil, invalid
			}
			ids = []pgtype.UUID{}
			for d.More() {
				var raw string
				if err := d.Decode(&raw); err != nil {
					return 0, nil, err
				}
				id, ok := parseID(raw)
				if !ok {
					return 0, nil, invalid
				}
				// Every encoded UUID consumes at least 39 bytes including its delimiter.
				if int64(len(ids)) >= limit/39 {
					return 0, nil, &http.MaxBytesError{Limit: limit}
				}
				ids = append(ids, id)
			}
			if _, err := d.Token(); err != nil {
				return 0, nil, err
			}
		default:
			return 0, nil, invalid
		}
	}
	if _, err := d.Token(); err != nil {
		return 0, nil, err
	}
	if _, err := d.Token(); err != io.EOF {
		if err != nil {
			return 0, nil, err
		}
		return 0, nil, invalid
	}
	if ids == nil || version < 1 || (name == "itemIds" && len(ids) == 0) {
		return 0, nil, invalid
	}
	return version, ids, nil
}

func changeOrder(store *persistence.Library, reorder bool) gin.HandlerFunc {
	return func(c *gin.Context) {
		id, ok := resourceID(c, "seriesId", "SERIES_NOT_FOUND")
		if !ok {
			return
		}
		if !isJSON(c.GetHeader("Content-Type")) {
			fail(c, 415, "UNSUPPORTED_MEDIA_TYPE", "Send an application/json request body.")
			return
		}
		name := "itemIds"
		if reorder {
			name = "orderedItemIds"
		}
		version, ids, err := decodeOrder(json.NewDecoder(c.Request.Body), name, max(MaxJSONBytes, c.GetInt64("seriesRequestLimit")))
		if err != nil {
			var tooLarge *http.MaxBytesError
			if errors.As(err, &tooLarge) {
				failJSONLimit(c, tooLarge.Limit)
				return
			}
			fail(c, 400, "VALIDATION_ERROR", "Send a positive Series version and an array of chapter IDs.")
			return
		}
		if !hasLibrary(c, store) {
			return
		}
		result, err := store.ChangeSeriesOrder(c.Request.Context(), persistence.SeriesVersion{ID: id, Version: version}, ids, reorder)
		if err != nil {
			failLibrary(c, err)
			return
		}
		c.JSON(200, gin.H{"affectedSeries": []persistence.SeriesVersion{result}})
	}
}

func seriesRef(id field[string], version field[int32]) (persistence.SeriesVersion, bool) {
	if !id.Set || !version.Set {
		return persistence.SeriesVersion{}, false
	}
	if id.Value == nil || version.Value == nil {
		return persistence.SeriesVersion{}, id.Value == nil && version.Value == nil
	}
	parsed, ok := parseID(*id.Value)
	return persistence.SeriesVersion{ID: parsed, Version: *version.Value}, ok && *version.Value > 0
}

func setItemSeries(store *persistence.Library) gin.HandlerFunc {
	return func(c *gin.Context) {
		id, ok := resourceID(c, "itemId", "ITEM_NOT_FOUND")
		var input struct {
			Source             field[string] `json:"expectedSeriesId"`
			SourceVersion      field[int32]  `json:"expectedSourceVersion"`
			Destination        field[string] `json:"seriesId"`
			DestinationVersion field[int32]  `json:"expectedDestinationVersion"`
		}
		if !ok || !DecodeJSON(c, &input) {
			return
		}
		src, srcOK := seriesRef(input.Source, input.SourceVersion)
		dst, dstOK := seriesRef(input.Destination, input.DestinationVersion)
		if !srcOK || !dstOK {
			fail(c, 400, "VALIDATION_ERROR", "Pair each Series ID with its current version or send two nulls.")
			return
		}
		if !hasLibrary(c, store) {
			return
		}
		result, err := store.SetItemSeries(c.Request.Context(), id, src, dst)
		if err != nil {
			failLibrary(c, err)
			return
		}
		c.JSON(200, gin.H{"affectedSeries": result})
	}
}

func deleteMembership(c *gin.Context) (persistence.SeriesVersion, bool) {
	query, err := url.ParseQuery(c.Request.URL.RawQuery)
	if err == nil && !query.Has("expectedSeriesId") && !query.Has("expectedSeriesVersion") {
		return persistence.SeriesVersion{}, true
	}
	id, idOK := parseID(query.Get("expectedSeriesId"))
	version, vOK := pageValue(query["expectedSeriesVersion"], 0, 2147483647)
	if err != nil || !idOK || len(query["expectedSeriesId"]) != 1 || !vOK || version < 1 {
		fail(c, 400, "VALIDATION_ERROR", "Confirm the current Series ID and version together.")
		return persistence.SeriesVersion{}, false
	}
	return persistence.SeriesVersion{ID: id, Version: version}, true
}
