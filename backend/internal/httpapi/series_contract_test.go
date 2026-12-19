package httpapi

import (
	"encoding/json"
	"log/slog"
	"net/http/httptest"
	"testing"

	"github.com/getkin/kin-openapi/openapi3"
	"github.com/getkin/kin-openapi/routers"
	"taotale/backend/internal/persistence"
	"taotale/backend/internal/tts"
)

func TestSeriesContract(t *testing.T) {
	spec, err := openapi3.NewLoader().LoadFromFile("../../api/openapi.yaml")
	if err != nil {
		t.Fatal(err)
	}
	for _, tc := range []struct {
		schema, body string
		valid        bool
	}{
		{"LibraryImport", `{"items":[],"series":[{"title":"茶","languageCode":"zh-CN","items":[{"title":"一","text":" 字 "}]}]}`, true},
		{"LibraryImport", `{"items":[],"series":[]}`, true},
		{"LibraryImport", `{}`, true},
		{"LibraryImport", `{"items":[]}`, true},
		{"LibraryImport", `{"series":[]}`, true},
		{"LibraryImport", `{"items":null,"series":null}`, true},
		{"LibraryImport", `{"series":[{"title":"A","languageCode":"ko-KR"}]}`, false},
		{"LibraryImport", `{"series":[{"title":"A","languageCode":"ko-KR","items":null}]}`, false},
		{"LibraryImport", `{"items":[],"series":[],"version":1}`, false},
		{"LibraryImport", `{"items":[{"title":"A","text":"A"}],"series":[]}`, false},
		{"LibraryImport", `{"items":[],"series":[{"title":"A","languageCode":"ko-KR","items":[{"title":"B","text":"B","position":1}]}]}`, false},
		{"LibraryImport", `{"items":[{"title":"A","text":" ","languageCode":"zh-CN"}],"series":[]}`, false},
		{"SeriesMetadataPatch", `{"expectedVersion":1,"coverImageId":null,"topicIds":[]}`, true},
		{"SeriesMetadataPatch", `{"expectedVersion":1,"languageCode":"ko-KR"}`, false},
		{"ItemCreate", `{"languageCode":"ko-KR","seriesId":"` + contractID + `"}`, true},
		{"ItemPatch", `{"expectedVersion":1,"seriesId":null}`, false},
		{"ItemPatch", `{"expectedVersion":1,"readingStatus":"completed"}`, false},
		{"ReorderSeriesItems", `{"expectedVersion":1,"orderedItemIds":["` + contractID + `","` + contractID + `"]}`, false},
		{"SetItemSeries", `{"expectedSeriesId":null,"expectedSourceVersion":null,"seriesId":"` + contractID + `","expectedDestinationVersion":3}`, true},
		{"SetItemSeries", `{"expectedSeriesId":null,"expectedSourceVersion":null,"seriesId":"` + contractID + `","expectedDestinationVersion":null}`, false},
		{"SetReadingStatus", `{"mode":"automatic","readingStatus":"completed"}`, false},
		{"SetReadingStatus", `{"mode":"automatic","readingStatus":"new","audioAssetId":"` + contractID + `"}`, false},
		{"SetReadingStatus", `{"mode":"automatic","readingStatus":"completed","audioAssetId":"` + contractID + `"}`, true},
		{"SetReadingStatus", `{"mode":"manual","readingStatus":"new"}`, true},
	} {
		var data any
		if err := json.Unmarshal([]byte(tc.body), &data); err != nil {
			t.Fatal(err)
		}
		if err := spec.Components.Schemas[tc.schema].Value.VisitJSON(data); (err == nil) != tc.valid {
			t.Errorf("%s %s: %v", tc.schema, tc.body, err)
		}
	}
}

func TestSeriesProjectionPostgres(t *testing.T) {
	pool, _ := libraryTestDatabase(t)
	ctx := t.Context()
	parent := fixtureUUID()
	_, err := pool.Exec(ctx, `WITH s AS (
 INSERT INTO library_series(id,user_id,language_code,title) SELECT $1,id,'zh-CN','Book' FROM users WHERE singleton RETURNING *
 )
 INSERT INTO library_items(user_id,language_code,title,series_id,series_position,reading_status,published_at)
 SELECT user_id,language_code,id::text||n,CASE WHEN n<5 THEN id END,CASE WHEN n<5 THEN n END,
 (ARRAY[NULL,'in_progress','completed','new',NULL])[n],CASE WHEN n BETWEEN 2 AND 4 THEN now() END
 FROM s CROSS JOIN generate_series(1,5) n`, parent)
	if err != nil {
		t.Fatal(err)
	}
	defer func() {
		if _, err := pool.Exec(ctx, "DELETE FROM library_items WHERE title LIKE $1", parent+"%"); err != nil {
			t.Error(err)
		}
		if _, err := pool.Exec(ctx, "DELETE FROM library_series WHERE id=$1", parent); err != nil {
			t.Error(err)
		}
	}()
	api := Router(HealthChecks{}, slog.New(slog.DiscardHandler), "", nil, nil, tts.Mock{}, &persistence.Library{Pool: pool})
	spec, err := openapi3.NewLoader().LoadFromFile("../../api/openapi.yaml")
	if err != nil {
		t.Fatal(err)
	}
	get := func(path, url string) map[string]any {
		t.Helper()
		req := httptest.NewRequest("GET", "http://localhost/api/v1"+url, nil)
		res := httptest.NewRecorder()
		api.ServeHTTP(res, req)
		item := spec.Paths.Find(path)
		requireContractResponse(t, req, &routers.Route{Spec: spec, Path: path, PathItem: item, Operation: item.Get}, res, 200)
		var value map[string]any
		if err := json.Unmarshal(res.Body.Bytes(), &value); err != nil {
			t.Fatal(err)
		}
		return value
	}
	filter := "/items?languageCode=zh-CN&sort=title_asc&q=" + parent
	page := get("/items", filter+"&standaloneOnly=true")
	if page["total"] != float64(1) || len(page["items"].([]any)) != 1 || page["items"].([]any)[0].(map[string]any)["series"] != nil {
		t.Fatal(page)
	}
	page = get("/items", filter)
	if page["total"] != float64(5) {
		t.Fatal(page)
	}
	items := page["items"].([]any)
	member := items[1].(map[string]any)
	if member["series"].(map[string]any)["title"] != "Book" || member["readingStatus"] != "in_progress" || member["seriesContext"] != nil {
		t.Fatal(member)
	}
	detail := get("/items/{itemId}", "/items/"+member["id"].(string))
	nav := detail["seriesContext"].(map[string]any)
	if nav["totalItems"] != float64(4) || nav["position"] != float64(2) || nav["previousItem"].(map[string]any)["publicationStatus"] != "draft" || nav["nextItem"].(map[string]any)["readingStatus"] != "completed" {
		t.Fatal(nav)
	}
	chapters := nav["chapters"].([]any)
	if nav["id"] != parent || nav["title"] != "Book" || len(chapters) != 4 {
		t.Fatal(nav)
	}
	for i, raw := range chapters {
		ref := raw.(map[string]any)
		want := items[i].(map[string]any)
		if len(ref) != 5 || ref["id"] != want["id"] || ref["title"] != want["title"] ||
			ref["position"] != float64(i+1) || ref["publicationStatus"] != want["status"] || ref["readingStatus"] != want["readingStatus"] {
			t.Fatalf("unexpected chapter %d: %v", i+1, ref)
		}
	}
	first := get("/items/{itemId}", "/items/"+items[0].(map[string]any)["id"].(string))["seriesContext"].(map[string]any)
	last := get("/items/{itemId}", "/items/"+items[3].(map[string]any)["id"].(string))["seriesContext"].(map[string]any)
	if first["previousItem"] != nil || last["nextItem"] != nil ||
		first["nextItem"].(map[string]any)["id"] != member["id"] || last["previousItem"].(map[string]any)["id"] != items[2].(map[string]any)["id"] {
		t.Fatal(first, last)
	}
	standalone := get("/items/{itemId}", "/items/"+items[4].(map[string]any)["id"].(string))
	if standalone["seriesContext"] != nil || standalone["series"] != nil {
		t.Fatal(standalone)
	}
}
