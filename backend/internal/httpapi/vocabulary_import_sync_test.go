package httpapi

import (
	"context"
	"encoding/json"
	"fmt"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/getkin/kin-openapi/openapi3"
	"github.com/getkin/kin-openapi/routers"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"taotale/backend/internal/persistence"
	"taotale/backend/internal/tts"
)

const syncRetryPath = "/import/vocabulary/{importId}/sync/retry"

func TestVocabularyImportSyncPostgres(t *testing.T) {
	admin, schema := libraryTestDatabase(t)
	for _, tc := range []struct {
		name string
		run  func(importSyncFixture, *testing.T)
	}{
		{"scoped matching and partial failure", importSyncFixture.partialFailure},
		{"worker connection loss and restart", importSyncFixture.restart},
		{"unsupported and updates only", importSyncFixture.ineligible},
		{"retry limit", importSyncFixture.retryLimit},
		{"ordinary item matching", importSyncFixture.ordinaryMatching},
	} {
		t.Run(tc.name, func(t *testing.T) {
			tc.run(newImportSyncFixture(t, admin, schema), t)
		})
	}
}

type importSyncFixture struct {
	confirmFixture
	retryRoute *routers.Route
}

func newImportSyncFixture(t *testing.T, admin *pgxpool.Pool, schema persistence.Schema) importSyncFixture {
	t.Helper()
	// Each worker can claim any job in its database. Give it a private queue.
	config := admin.Config()
	config.ConnConfig.Database = "taotale_sync_" + strings.ReplaceAll(fixtureUUID(), "-", "")
	name := pgx.Identifier{config.ConnConfig.Database}.Sanitize()
	if _, err := admin.Exec(t.Context(), "CREATE DATABASE "+name); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		if _, err := admin.Exec(ctx, "DROP DATABASE "+name); err != nil {
			t.Error(err)
		}
	})
	pool, err := pgxpool.NewWithConfig(t.Context(), config)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(pool.Close)
	if err := schema.Prepare(t.Context(), pool); err != nil {
		t.Fatal(err)
	}
	store := &persistence.Library{Pool: pool}
	api := Router(HealthChecks{}, slog.New(slog.DiscardHandler), "", nil, nil, tts.Mock{}, store)
	spec, err := openapi3.NewLoader().LoadFromFile("../../api/openapi.yaml")
	if err != nil {
		t.Fatal(err)
	}
	route := func(path string) *routers.Route {
		item := spec.Paths.Find(path)
		return &routers.Route{Spec: spec, Path: path, PathItem: item, Operation: item.Post}
	}
	return importSyncFixture{confirmFixture{pool, api, store, route(confirmPath)}, route(syncRetryPath)}
}

func (f importSyncFixture) item(t *testing.T, id, language, text string, published bool) {
	t.Helper()
	_, err := f.pool.Exec(t.Context(), `INSERT INTO library_items (id,user_id,language_code,source_text,published_at,reading_status)
		SELECT $1,id,$2,$3,CASE WHEN $4::boolean THEN clock_timestamp() END,CASE WHEN $4 THEN 'new' END FROM users WHERE singleton`,
		id, language, text, published)
	if err != nil {
		t.Fatal(err)
	}
}

func (f importSyncFixture) retry(t *testing.T, id string, status int) map[string]any {
	t.Helper()
	url := "http://localhost/api/v1" + strings.Replace(syncRetryPath, "{importId}", id, 1)
	req := httptest.NewRequest(http.MethodPost, url, nil)
	res := httptest.NewRecorder()
	f.api.ServeHTTP(res, req)
	requireContractResponse(t, req, f.retryRoute, res, status)
	var result map[string]any
	if err := json.Unmarshal(res.Body.Bytes(), &result); err != nil {
		t.Fatal(err)
	}
	return result
}

func (f importSyncFixture) startWorker(t *testing.T) func() {
	t.Helper()
	ctx, cancel := context.WithCancel(t.Context())
	done := make(chan struct{})
	go func() {
		defer close(done)
		_ = f.store.RunVocabularyImportSync(ctx, slog.New(slog.DiscardHandler))
	}()
	stop := func() { cancel(); <-done }
	t.Cleanup(stop)
	return stop
}

func waitForImportSync(t *testing.T, condition func() bool) {
	t.Helper()
	deadline := time.Now().Add(10 * time.Second)
	for time.Now().Before(deadline) {
		if condition() {
			return
		}
		time.Sleep(20 * time.Millisecond)
	}
	t.Fatal("timed out waiting for import synchronization")
}

func (f importSyncFixture) replayState(t *testing.T, key string, body map[string]any, state string) map[string]any {
	t.Helper()
	var sync map[string]any
	waitForImportSync(t, func() bool {
		sync = f.check(t, key, body, 200)["sync"].(map[string]any)
		return sync["state"] == state
	})
	return sync
}

func (f importSyncFixture) referenceRows(t *testing.T) []string {
	t.Helper()
	rows, err := f.pool.Query(t.Context(), `SELECT library_item_id::text || '/' || word || '/' || manual_linked::text || '/' || auto_linked::text
		FROM vocabulary_references JOIN vocabulary_entries ON vocabulary_entries.id = vocabulary_entry_id
		ORDER BY library_item_id, word COLLATE "C"`)
	if err != nil {
		t.Fatal(err)
	}
	result, err := pgx.CollectRows(rows, pgx.RowTo[string])
	if err != nil {
		t.Fatal(err)
	}
	return result
}

func (f importSyncFixture) partialFailure(t *testing.T) {
	ctx := t.Context()
	items := []string{fixtureUUID(), fixtureUUID()}
	slices.Sort(items)
	for _, id := range items {
		f.item(t, id, "zh-CN", "财政 赋税 其他 原有", true)
	}
	f.item(t, fixtureUUID(), "ko-KR", "财政 赋税", true)
	f.item(t, fixtureUUID(), "zh-CN", "财政 赋税", false)

	existing := f.word(t, "原有")
	f.word(t, "其他")
	// An obsolete automatic reference is outside the import's scope.
	if _, err := f.pool.Exec(ctx, "UPDATE library_items SET source_text='财政 赋税 其他' WHERE id=$1", items[0]); err != nil {
		t.Fatal(err)
	}
	if _, err := f.pool.Exec(ctx, `INSERT INTO vocabulary_references (user_id,language_code,vocabulary_entry_id,library_item_id,manual_linked,auto_linked)
		VALUES ($1,'zh-CN',$2,$3,true,true)`, existing.UserID, existing.ID, items[0]); err != nil {
		t.Fatal(err)
	}

	deleteItem := fixtureUUID()
	f.item(t, deleteItem, "zh-CN", "。", true)
	body := confirmBody(createRow(0, "财政"), createRow(1, "赋税"), updateRow(2, existing, map[string]any{"note": "reviewed"}))
	key := fixtureUUID()
	receipt := f.check(t, key, body, 200)
	id := receipt["importId"].(string)
	if sync := receipt["sync"].(map[string]any); sync["state"] != "PENDING" {
		t.Fatal(sync)
	}
	if _, err := f.pool.Exec(ctx, "DELETE FROM library_items WHERE id=$1", deleteItem); err != nil {
		t.Fatal(err)
	}
	f.item(t, fixtureUUID(), "zh-CN", "财政 赋税", true) // Published after confirmation.
	manual, err := f.store.FindVocabulary(ctx, "zh-CN", "财政")
	if err != nil || manual == nil {
		t.Fatal(err)
	}
	if _, err := f.pool.Exec(ctx, `INSERT INTO vocabulary_references (user_id,language_code,vocabulary_entry_id,library_item_id,manual_linked)
		VALUES ($1,'zh-CN',$2,$3,true)`, manual.UserID, manual.ID, items[0]); err != nil {
		t.Fatal(err)
	}
	// Fail after creating references for the second item. The first item and
	// the import have already committed. The failing item's writes roll back.
	ddl := fmt.Sprintf(`CREATE FUNCTION fail_sync() RETURNS trigger LANGUAGE plpgsql AS $$
		BEGIN RAISE EXCEPTION 'private test condition'; END; $$;
		CREATE TRIGGER fail_sync BEFORE UPDATE OF sync_after_item_id ON vocabulary_import_executions
		FOR EACH ROW WHEN (NEW.sync_after_item_id = '%s'::uuid) EXECUTE FUNCTION fail_sync()`, items[1])
	if _, err := f.pool.Exec(ctx, ddl); err != nil {
		t.Fatal(err)
	}
	stop := f.startWorker(t)
	failed := f.replayState(t, key, body, "FAILED")
	if failed["errorCode"] != "SYNC_FAILED" || failed["retryAvailable"] != true || failed["matchingItems"] != float64(1) || failed["createdReferences"] != float64(1) ||
		strings.Contains(fmt.Sprint(failed), "private test condition") {
		t.Fatal(failed)
	}
	if refs := f.referenceRows(t); len(refs) != 3 {
		t.Fatal(refs)
	}
	stop()

	// Deletion and recreation while the job is failed must respect historical IDs.
	deleted, err := f.store.FindVocabulary(ctx, "zh-CN", "赋税")
	if err != nil || deleted == nil {
		t.Fatal(err)
	}
	if err := f.store.DeleteVocabulary(ctx, deleted.ID); err != nil {
		t.Fatal(err)
	}
	f.word(t, "赋税")
	if _, err := f.pool.Exec(ctx, "DROP TRIGGER fail_sync ON vocabulary_import_executions"); err != nil {
		t.Fatal(err)
	}
	if _, err := f.pool.Exec(ctx, "UPDATE vocabulary_entries SET note='edited after import' WHERE id=$1", existing.ID); err != nil {
		t.Fatal(err)
	}
	for range 2 {
		if got := f.retry(t, id, 200)["sync"].(map[string]any)["state"]; got != "PENDING" {
			t.Fatal(got)
		}
	}
	f.startWorker(t)
	completed := f.replayState(t, key, body, "COMPLETED")
	if completed["matchingItems"] != float64(2) || completed["createdReferences"] != float64(2) || completed["processedNewWords"] != float64(1) {
		t.Fatal(completed)
	}
	if f.retry(t, id, 200)["sync"].(map[string]any)["state"] != "COMPLETED" {
		t.Fatal("completed import was requeued")
	}
	want := []string{items[0] + "/原有/true/true", items[0] + "/财政/true/true", items[1] + "/财政/false/true"}
	if refs := f.referenceRows(t); !slices.Equal(refs, want) {
		t.Fatalf("references %v, wanted %v", refs, want)
	}
	original, err := f.store.GetVocabulary(ctx, existing.ID)
	if err != nil || original.Note.String != "edited after import" {
		t.Fatal(original, err)
	}
}

func (f importSyncFixture) restart(t *testing.T) {
	ctx := t.Context()
	items := []string{fixtureUUID(), fixtureUUID()}
	slices.Sort(items)
	for _, id := range items {
		f.item(t, id, "zh-CN", "重启", true)
	}
	key, body := fixtureUUID(), confirmBody(createRow(0, "重启"))
	receipt := f.check(t, key, body, 200)
	ddl := fmt.Sprintf(`CREATE FUNCTION pause_sync() RETURNS trigger LANGUAGE plpgsql AS $$
		BEGIN PERFORM pg_advisory_xact_lock(947011012); RETURN NEW; END; $$;
		CREATE TRIGGER pause_sync AFTER INSERT ON vocabulary_references
		FOR EACH ROW WHEN (NEW.library_item_id = '%s'::uuid) EXECUTE FUNCTION pause_sync()`, items[1])
	if _, err := f.pool.Exec(ctx, ddl); err != nil {
		t.Fatal(err)
	}
	gate, err := f.pool.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer gate.Rollback(ctx)
	if _, err := gate.Exec(ctx, "SELECT pg_advisory_xact_lock(947011012)"); err != nil {
		t.Fatal(err)
	}
	stopFirst := f.startWorker(t)
	stopSecond := f.startWorker(t)
	var blocked uint32
	waitForImportSync(t, func() bool {
		err := f.pool.QueryRow(ctx, `SELECT pid FROM pg_stat_activity WHERE datname=current_database()
			AND $1::int = ANY(pg_blocking_pids(pid))`, gate.Conn().PgConn().PID()).Scan(&blocked)
		if err != nil && err != pgx.ErrNoRows {
			t.Fatal(err)
		}
		return err == nil
	})
	if sync := f.retry(t, receipt["importId"].(string), 200)["sync"].(map[string]any); sync["state"] != "PROCESSING" || sync["createdReferences"] != float64(1) {
		t.Fatal(sync)
	}
	var terminated bool
	if err := f.pool.QueryRow(ctx, "SELECT pg_terminate_backend($1, 1000)", blocked).Scan(&terminated); err != nil || !terminated {
		t.Fatal(terminated, err)
	}
	stopFirst()
	stopSecond()
	if err := gate.Rollback(ctx); err != nil {
		t.Fatal(err)
	}
	if refs := f.referenceRows(t); len(refs) != 1 {
		t.Fatal(refs)
	}
	// A new worker can take the transaction lock and finish the durable cursor.
	f.startWorker(t)
	if sync := f.replayState(t, key, body, "COMPLETED"); sync["createdReferences"] != float64(2) || sync["matchingItems"] != float64(2) {
		t.Fatal(sync)
	}
	if refs := f.referenceRows(t); len(refs) != 2 {
		t.Fatal(refs)
	}
}

func (f importSyncFixture) ineligible(t *testing.T) {
	f.retry(t, fixtureUUID(), 404)
	entry := f.word(t, "existing")
	f.item(t, fixtureUUID(), "zh-CN", "existing", true)
	updates := confirmBody(updateRow(0, entry, map[string]any{"note": "update"}))
	update := f.check(t, fixtureUUID(), updates, 200)
	korean := confirmBody(createRow(0, "학교"))
	korean["languageCode"] = "ko-KR"
	key := fixtureUUID()
	f.item(t, fixtureUUID(), "ko-KR", "학교", true)
	koreanReceipt := f.check(t, key, korean, 200)
	f.startWorker(t)
	if sync := f.replayState(t, key, korean, "FAILED"); sync["errorCode"] != "MATCHING_UNSUPPORTED" || sync["retryAvailable"] != false {
		t.Fatal(sync)
	}
	for _, result := range []struct {
		receipt map[string]any
		state   string
	}{{update, "NOT_REQUIRED"}, {koreanReceipt, "FAILED"}} {
		if state := f.retry(t, result.receipt["importId"].(string), 200)["sync"].(map[string]any)["state"]; state != result.state {
			t.Fatal(state)
		}
	}
	if refs := f.referenceRows(t); len(refs) != 0 {
		t.Fatal(refs)
	}
}

func (f importSyncFixture) retryLimit(t *testing.T) {
	f.item(t, fixtureUUID(), "zh-CN", "财政", true)
	key, body := fixtureUUID(), confirmBody(createRow(0, "财政"))
	id := f.check(t, key, body, 200)["importId"].(string)
	_, err := f.pool.Exec(t.Context(), `CREATE FUNCTION fail_link() RETURNS trigger LANGUAGE plpgsql AS $$
		BEGIN RAISE EXCEPTION 'write failure'; END; $$;
		CREATE TRIGGER fail_link BEFORE INSERT ON vocabulary_references FOR EACH ROW EXECUTE FUNCTION fail_link()`)
	if err != nil {
		t.Fatal(err)
	}
	f.startWorker(t)
	for attempt := 1; attempt <= persistence.ImportSyncFailureLimit; attempt++ {
		failed := f.replayState(t, key, body, "FAILED")
		available := attempt < persistence.ImportSyncFailureLimit
		if failed["retryAvailable"] != available {
			t.Fatalf("attempt %d: %v", attempt, failed)
		}
		retry := f.retry(t, id, 200)["sync"].(map[string]any)
		if !available && retry["state"] != "FAILED" {
			t.Fatal(retry)
		}
	}
	var failures int
	if err := f.pool.QueryRow(t.Context(), "SELECT sync_failed_attempts FROM vocabulary_import_executions WHERE id=$1", id).Scan(&failures); err != nil || failures != persistence.ImportSyncFailureLimit {
		t.Fatal(failures, err)
	}
}

func (f importSyncFixture) ordinaryMatching(t *testing.T) {
	ctx := t.Context()
	itemID := fixtureUUID()
	f.item(t, itemID, "zh-CN", "新词", true)
	f.word(t, "新词")
	old := f.word(t, "旧词")
	if _, err := f.pool.Exec(ctx, `INSERT INTO vocabulary_references (user_id,language_code,vocabulary_entry_id,library_item_id,manual_linked,auto_linked)
		VALUES ($1,'zh-CN',$2,$3,true,true)`, old.UserID, old.ID, itemID); err != nil {
		t.Fatal(err)
	}
	id, _ := parseID(itemID)
	for range 2 {
		count, err := f.store.SyncItemVocabulary(ctx, id)
		if err != nil || count != 1 {
			t.Fatal(count, err)
		}
	}
	want := []string{itemID + "/新词/false/true", itemID + "/旧词/true/false"}
	if refs := f.referenceRows(t); !slices.Equal(refs, want) {
		t.Fatalf("references %v, wanted %v", refs, want)
	}
}
