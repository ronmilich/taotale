package httpapi

import (
	"bytes"
	"encoding/json"
	"fmt"
	"log/slog"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/getkin/kin-openapi/openapi3"
	"github.com/getkin/kin-openapi/routers"
	"taotale/backend/internal/media"
	"taotale/backend/internal/persistence"
	"taotale/backend/internal/tts"
)

func seriesAPI(t *testing.T, store *persistence.Library) func(string, string, string, int) map[string]any {
	t.Helper()
	api := Router(HealthChecks{}, slog.New(slog.DiscardHandler), "", nil, nil, tts.Mock{}, store)
	spec, err := openapi3.NewLoader().LoadFromFile("../../api/openapi.yaml")
	if err != nil {
		t.Fatal(err)
	}
	return func(method, path, body string, status int) map[string]any {
		t.Helper()
		req := httptest.NewRequest(method, "http://localhost/api/v1"+path, strings.NewReader(body))
		if body != "" {
			req.Header.Set("Content-Type", "application/json")
		}
		res := httptest.NewRecorder()
		api.ServeHTTP(res, req)
		parts := strings.Split(req.URL.Path[len("/api/v1"):], "/")
		if len(parts) > 2 {
			parts[2] = map[string]string{"items": "{itemId}", "series": "{seriesId}", "topics": "{topicId}"}[parts[1]]
		}
		route := strings.Join(parts, "/")
		item := spec.Paths.Find(route)
		requireContractResponse(t, req, &routers.Route{Spec: spec, Path: route, PathItem: item, Operation: item.GetOperation(method)}, res, status)
		var out map[string]any
		if status != 204 {
			if err := json.Unmarshal(res.Body.Bytes(), &out); err != nil {
				t.Fatal(err)
			}
		}
		return out
	}
}

func TestSeriesLifecyclePostgres(t *testing.T) {
	pool, _ := libraryTestDatabase(t)
	ctx := t.Context()
	root := t.TempDir()
	if err := media.PrepareRoot(root); err != nil {
		t.Fatal(err)
	}
	store := &persistence.Library{Pool: pool, MediaRoot: root}
	call := seriesAPI(t, store)
	cover, err := store.CreateCover(ctx, bytes.NewReader(paddedPNG(t, 200)), "image/png")
	if err != nil {
		t.Fatal(err)
	}
	coverPath := filepath.Join(root, cover.StorageKey)
	label := fixtureUUID()
	topic := call("POST", "/topics", `{"name":"`+label+`"}`, 201)["id"].(string)
	create := func(title string) string {
		t.Helper()
		r := call("POST", "/series", fmt.Sprintf(`{"languageCode":"zh-CN","title":%q,"description":"initial","topicIds":[%q],"coverImageId":%q}`, title, topic, cover.ID.String()), 201)
		if r["version"] != float64(1) || r["readingStatus"] != nil || len(r["topics"].([]any)) != 1 {
			t.Fatal(r)
		}
		return r["id"].(string)
	}
	a, b := create(label+"%"), create(label+"B")
	path := "/series/" + a
	page := call("GET", "/series?languageCode=zh-CN&q="+label+"%25&pageSize=1", "", 200)
	if page["total"] != float64(1) || page["series"].([]any)[0].(map[string]any)["id"] != a {
		t.Fatal(page)
	}
	check := func(id string, version int, expected ...string) map[string]any {
		t.Helper()
		result := call("GET", "/series/"+id, "", 200)
		r := result["series"].(map[string]any)
		chapters := result["chapters"].([]any)
		if r["version"] != float64(version) || len(chapters) != len(expected) {
			t.Fatal(result)
		}
		for i, c := range chapters {
			row := c.(map[string]any)
			if row["position"] != float64(i+1) || row["itemId"] != expected[i] {
				t.Fatal(chapters)
			}
		}
		return r
	}
	initial := check(a, 1)
	call("PUT", path+"/favorite", `{"isFavorite":true}`, 200)
	if r := check(a, 1); r["updatedAt"] != initial["updatedAt"] || r["isFavorite"] != true {
		t.Fatal(r)
	}
	call("PATCH", path, `{"expectedVersion":1,"title":"lost","coverImageId":null,"topicIds":["`+fixtureUUID()+`"]}`, 404)
	if r := check(a, 1); r["title"] != initial["title"] || r["coverImageId"] == nil {
		t.Fatal(r)
	}
	call("PATCH", path, `{"expectedVersion":1,"description":null,"coverImageId":null,"topicIds":[]}`, 200)
	call("PATCH", path, `{"expectedVersion":1,"title":"stale"}`, 409)
	if _, err := os.Stat(coverPath); err != nil {
		t.Fatal(err)
	}
	call("DELETE", "/topics/"+topic, "", 204)
	if r := check(b, 1); len(r["topics"].([]any)) != 0 {
		t.Fatal(r)
	}
	draft := func(language, parent string, status int) string {
		t.Helper()
		body := fmt.Sprintf(`{"languageCode":%q,"title":%q,"sourceText":"  原文\r\n","isFavorite":true`, language, label)
		if parent != "" {
			body += `,"seriesId":"` + parent + `"`
		}
		r := call("POST", "/items", body+"}", status)
		if status != 201 {
			return ""
		}
		if parent != "" && r["series"].(map[string]any)["id"] != parent {
			t.Fatal(r)
		}
		return r["id"].(string)
	}
	defer func() {
		if _, err := pool.Exec(ctx, "DELETE FROM library_items WHERE title=$1", label); err != nil {
			t.Error(err)
		}
	}()
	draft("ko-KR", a, 409)
	x, y, z, k := draft("zh-CN", "", 201), draft("zh-CN", "", 201), draft("zh-CN", a, 201), draft("ko-KR", "", 201)
	statusPath := "/items/" + y + "/reading-status"
	const complete = `{"mode":"manual","readingStatus":"completed"}`
	call("PUT", "/items/"+fixtureUUID()+"/reading-status", complete, 404)
	call("PUT", statusPath, complete, 409)
	for _, invalid := range []string{
		`{"mode":"manual","readingStatus":"completed","audioAssetId":null}`,
		`{"mode":"automatic","readingStatus":"new","audioAssetId":"` + fixtureUUID() + `"}`,
		`{"mode":"automatic","readingStatus":"completed","audioAssetId":"invalid"}`,
		`{"mode":"automatic","readingStatus":"in_progress"}`,
		`{"mode":"manual","readingStatus":"draft"}`,
		`{"mode":"other","readingStatus":"new"}`,
		`{"mode":"manual","readingStatus":"new","userId":"other"}`,
	} {
		call("PUT", statusPath, invalid, 400)
	}
	if r := call("GET", "/items/"+y, "", 200); r["readingStatus"] != nil {
		t.Fatal(r)
	}
	// A published text with no recording still supports silent reading.
	if _, err := pool.Exec(ctx, "UPDATE library_items SET published_at=now(), reading_status='new' WHERE id=$1", y); err != nil {
		t.Fatal(err)
	}
	if r := call("PUT", statusPath, complete, 200); r["id"] != y || r["readingStatus"] != "completed" {
		t.Fatal(r)
	}
	snapshot := func(id string) string {
		t.Helper()
		var s string
		if err := pool.QueryRow(ctx, "SELECT (to_jsonb(i)-'series_id'-'series_position')::text FROM library_items i WHERE id=$1", id).Scan(&s); err != nil {
			t.Fatal(err)
		}
		return s
	}
	before := snapshot(y)
	_, err = pool.Exec(ctx, `WITH v AS (INSERT INTO vocabulary_entries(user_id,language_code,word,normalized_word_key,source_item_id)
 SELECT id,'zh-CN',$1,$1,$2 FROM users WHERE singleton RETURNING *)
 INSERT INTO vocabulary_references(user_id,language_code,vocabulary_entry_id,library_item_id,manual_linked)
 SELECT user_id,language_code,id,$3,true FROM v`, label, z, y)
	if err != nil {
		t.Fatal(err)
	}
	defer pool.Exec(ctx, "DELETE FROM vocabulary_entries WHERE normalized_word_key=$1", label)
	batch := func(reorder bool, v, status int, ids ...string) {
		t.Helper()
		method, suffix, name := "POST", "/items", "itemIds"
		if reorder {
			method, suffix, name = "PUT", "/order", "orderedItemIds"
		}
		body, _ := json.Marshal(map[string]any{"expectedVersion": v, name: ids})
		call(method, path+suffix, string(body), status)
	}
	batch(false, 3, 400, x, x)
	batch(false, 3, 409, x, k)
	batch(false, 3, 409, x, z)
	batch(false, 3, 404, x, fixtureUUID())
	check(a, 3, z)
	batch(false, 3, 200, y, x)
	check(a, 4, z, y, x)
	batch(true, 4, 409, x, z)
	batch(true, 4, 409, x, z, fixtureUUID())
	batch(true, 4, 400, x, x, z)
	batch(true, 4, 200, x, y, z)
	stamp := check(a, 5, x, y, z)["updatedAt"]
	batch(true, 5, 200, x, y, z)
	move := func(source, dest any, sv, dv any, status int) {
		t.Helper()
		body, _ := json.Marshal(map[string]any{"expectedSeriesId": source, "expectedSourceVersion": sv, "seriesId": dest, "expectedDestinationVersion": dv})
		call("PUT", "/items/"+y+"/series", string(body), status)
	}
	move(a, a, 5, 5, 200)
	if check(a, 5, x, y, z)["updatedAt"] != stamp {
		t.Fatal("no-op changed timestamp")
	}
	move(nil, b, nil, 1, 409)
	move(a, b, 5, 2, 409)
	move(a, b, 5, 1, 200)
	check(a, 6, x, z)
	check(b, 2, y)
	move(b, nil, 2, nil, 200)
	check(b, 3)
	move(nil, a, nil, 6, 200)
	check(a, 7, x, z, y)
	if before != snapshot(y) {
		t.Fatal("membership modified content")
	}
	call("DELETE", "/items/"+z, "", 409)
	confirm := "/items/" + z + "?expectedSeriesId=" + a + "&expectedSeriesVersion="
	call("DELETE", confirm+"6", "", 409)
	call("DELETE", confirm+"7", "", 204)
	check(a, 8, x, y)
	call("DELETE", path+"?expectedVersion=7", "", 409)
	call("DELETE", path+"?expectedVersion=8", "", 204)
	draft("zh-CN", a, 404)
	var linked bool
	if err := pool.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM vocabulary_entries v JOIN vocabulary_references r ON r.vocabulary_entry_id=v.id
 WHERE v.normalized_word_key=$1 AND v.source_item_id IS NULL AND r.library_item_id=$2 AND r.manual_linked)`, label, y).Scan(&linked); err != nil || !linked {
		t.Fatal(err, linked)
	}
	var remaining int
	if err := pool.QueryRow(ctx, "SELECT count(*) FROM library_items WHERE title=$1 AND series_id IS NULL AND series_position IS NULL", label).Scan(&remaining); err != nil || remaining != 3 || before != snapshot(y) {
		t.Fatal(err, remaining)
	}
	call("DELETE", "/series/"+b+"?expectedVersion=3", "", 204)
	if _, err := os.Stat(coverPath); !os.IsNotExist(err) {
		t.Fatal("unused Series cover retained", err)
	}
}
