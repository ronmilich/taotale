package httpapi

import (
	"encoding/json"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/getkin/kin-openapi/openapi3"
	"github.com/getkin/kin-openapi/routers"
	"taotale/backend/internal/contentimport"
	"taotale/backend/internal/persistence"
	"taotale/backend/internal/tts"
)

func importRequest(key, body string) *http.Request {
	req := httptest.NewRequest("POST", "http://localhost/api/v1/import/library", strings.NewReader(body))
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Idempotency-Key", key)
	return req
}

func TestLibraryImportPostgres(t *testing.T) {
	pool, _ := libraryTestDatabase(t)
	ctx := t.Context()
	api := Router(HealthChecks{}, slog.New(slog.DiscardHandler), "", nil, nil, tts.Mock{}, &persistence.Library{Pool: pool})
	post := func(key, body string) *httptest.ResponseRecorder {
		res := httptest.NewRecorder()
		api.ServeHTTP(res, importRequest(key, body))
		return res
	}
	exec := func(sql string, args ...any) {
		t.Helper()
		if _, err := pool.Exec(ctx, sql, args...); err != nil {
			t.Fatal(err)
		}
	}
	check := func(sql string, args ...any) {
		t.Helper()
		var ok bool
		if err := pool.QueryRow(ctx, "SELECT "+sql, args...).Scan(&ok); err != nil || !ok {
			t.Fatalf("%s: %v", sql, err)
		}
	}
	snapshot := func() string {
		t.Helper()
		var counts string
		if err := pool.QueryRow(ctx, `SELECT json_build_array(
  (SELECT count(*) FROM library_items),(SELECT count(*) FROM library_series),
  (SELECT count(*) FROM item_topics),(SELECT count(*) FROM series_topics),
  (SELECT count(*) FROM topics),(SELECT count(*) FROM idempotency_records))::text`).Scan(&counts); err != nil {
			t.Fatal(err)
		}
		return counts
	}
	var generations, words int
	if err := pool.QueryRow(ctx, "SELECT (SELECT count(*) FROM audio_generations),(SELECT count(*) FROM vocabulary_entries)").Scan(&generations, &words); err != nil {
		t.Fatal(err)
	}
	key := fixtureUUID()
	const body = `{"items":[{"languageCode":"ko-KR","title":"M7 draft","text":"  차\r\n𠀀  ","topics":[" Science ","SCIENCE"," Straße ","STRASSE"],"description":"desc","notes":"notes","difficulty":"advanced","isFavorite":true}],"series":[{"languageCode":"zh-CN","title":"M7 book","items":[]},{"languageCode":"zh-CN","title":"M7 book","topics":["strasse"],"isFavorite":true,"items":[{"title":"M7 draft","text":"二","topics":["science"]},{"title":"M7 draft","languageCode":"zh-CN","text":"一"}]}]}`
	before := snapshot()
	empty := post(key, `{"items":[],"series":[]}`)
	if empty.Code != 200 || !strings.Contains(empty.Body.String(), `"seriesCreated":0`) {
		t.Fatal(empty.Body)
	}
	assertAPIError(t, post(key, strings.Replace(body, `"text":"一"`, `"text":null`, 1)), 400, "VALIDATION_ERROR")
	exec("UPDATE learning_languages SET enabled=false WHERE code='ko-KR'")
	disabled := post(key, body)
	exec("UPDATE learning_languages SET enabled=true WHERE code='ko-KR'")
	assertAPIError(t, disabled, 400, "VALIDATION_ERROR")
	if !strings.Contains(disabled.Body.String(), "items[0].languageCode") {
		t.Fatal(disabled.Body)
	}
	// Fail after Topics, a standalone draft, parents and the first chapter were inserted.
	exec(`ALTER TABLE library_items ADD CONSTRAINT import_fault CHECK (title <> 'M7 draft' OR source_text <> '一') NOT VALID`)
	assertAPIError(t, post(key, body), 503, "SERVICE_UNAVAILABLE")
	exec("ALTER TABLE library_items DROP CONSTRAINT import_fault")
	// A receipt failure after all joins must also roll back the entire document.
	exec(`ALTER TABLE idempotency_records ADD CONSTRAINT receipt_fault CHECK (operation <> 'import_library') NOT VALID`)
	assertAPIError(t, post(key, body), 503, "SERVICE_UNAVAILABLE")
	exec("ALTER TABLE idempotency_records DROP CONSTRAINT receipt_fault")
	if snapshot() != before {
		t.Fatal("partial import or no-op receipt persisted")
	}

	spec, err := openapi3.NewLoader().LoadFromFile("../../api/openapi.yaml")
	if err != nil {
		t.Fatal(err)
	}
	path := spec.Paths.Find("/import/library")
	receipt := func(res *httptest.ResponseRecorder, want contentimport.Result) {
		t.Helper()
		requireContractResponse(t, importRequest(key, body), &routers.Route{Spec: spec, Path: "/import/library", PathItem: path, Operation: path.Post}, res, 200)
		var got contentimport.Result
		if err := json.Unmarshal(res.Body.Bytes(), &got); err != nil || got != want {
			t.Fatalf("%v: %s", err, res.Body)
		}
	}
	results := make(chan *httptest.ResponseRecorder, 6)
	for range cap(results) {
		go func() { results <- post(key, body) }()
	}
	want := contentimport.Result{Standalone: 1, Series: 2, Chapters: 2, Topics: 1}
	for range cap(results) {
		receipt(<-results, want)
	}
	check("count(*)=3 AND bool_and(published_at IS NULL AND reading_status IS NULL AND active_audio_asset_id IS NULL AND version=1 AND voice_id IS NULL AND speaking_rate IS NULL) FROM library_items WHERE title='M7 draft'")
	check(`count(*)=1 FROM library_items WHERE series_id IS NULL AND language_code='ko-KR' AND title='M7 draft' AND source_text=$1 AND notes='notes' AND difficulty='advanced' AND description='desc' AND is_favorite`, "  차\r\n𠀀  ")
	check("count(*)=2 AND bool_and(version=1) FROM library_series WHERE title='M7 book'")
	check(`array_agg(i.source_text ORDER BY i.series_position)=ARRAY['二','一'] AND bool_and(s.is_favorite AND NOT i.is_favorite) FROM library_items i JOIN library_series s ON s.id=i.series_id WHERE s.title='M7 book'`)
	check("count(*)=1 FROM topics WHERE name='Straße' AND name_key='strasse' AND system_key IS NULL AND light_background='#ECE7FA'")
	check(`count(*)=1 FROM series_topics st JOIN topics t ON st.topic_id=t.id WHERE t.name_key='strasse'`)
	check(`count(*)=3 AND count(*) FILTER(WHERE t.system_key='science' AND i.series_position=1)=1 AND count(*) FILTER(WHERE i.series_id IS NULL)=2 FROM item_topics it JOIN topics t ON it.topic_id=t.id JOIN library_items i ON it.item_id=i.id WHERE i.title='M7 draft'`)
	saved := snapshot()
	receipt(post(key, body), want)
	assertAPIError(t, post(key, body+" "), 409, "IDEMPOTENCY_KEY_REUSED")
	exec("UPDATE idempotency_records SET expires_at=now() WHERE key=$1", key)
	assertAPIError(t, post(key, body), 409, "IDEMPOTENCY_KEY_EXPIRED")
	if snapshot() != saved {
		t.Fatal("replay changed content")
	}
	want.Topics = 0
	receipt(post(fixtureUUID(), body), want)
	check("count(*)=6 FROM library_items WHERE title='M7 draft'")
	for _, topic := range []string{"M7 shared", "m7 SHARED"} {
		go func() {
			results <- post(fixtureUUID(), `{"items":[{"title":"A","text":"A","languageCode":"ko-KR","topics":["`+topic+`"]}],"series":[]}`)
		}()
	}
	var created int32
	for range 2 {
		res := <-results
		var result contentimport.Result
		if res.Code != 200 || json.Unmarshal(res.Body.Bytes(), &result) != nil || result.Standalone != 1 {
			t.Fatal(res.Body)
		}
		created += result.Topics
	}
	if created != 1 {
		t.Fatal("concurrent Topic creation", created)
	}
	check("count(*)=2 FROM item_topics it JOIN topics t ON t.id=it.topic_id WHERE t.name_key='m7 shared'")
	// Cross a pipeline boundary, then assign the next parent's first chapter.
	large := `{"items":[],"series":[{"title":"M7 large","languageCode":"zh-CN","items":[` +
		strings.Repeat(`{"title":"Same","text":"A"},`, 512) +
		`{"title":"Last","text":"B"}]},{"title":"M7 next","languageCode":"ko-KR","items":[{"title":"Next","text":"C"}]}]}`
	large += strings.Repeat(" ", libraryImportBytes-len(large))
	receipt(post(fixtureUUID(), large), contentimport.Result{Series: 2, Chapters: 514})
	check(`count(*)=513 AND bool_and((series_position=513)=(source_text='B')) FROM library_items i JOIN library_series s ON s.id=i.series_id WHERE s.title='M7 large'`)
	check(`count(*)=1 FROM library_items i JOIN library_series s ON s.id=i.series_id WHERE s.title='M7 next' AND series_position=1 AND source_text='C'`)
	check("(SELECT count(*) FROM audio_generations)=$1 AND (SELECT count(*) FROM vocabulary_entries)=$2", generations, words)
}
