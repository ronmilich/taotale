package httpapi

import (
	"fmt"
	"reflect"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgtype"
	"taotale/backend/internal/persistence"
	"taotale/backend/internal/persistence/queries"
	"taotale/backend/internal/practice"
	"taotale/backend/internal/practice/scheduler"
)

func (f *lifecycleFixture) selectedEntry(session string, ordinal int) pgtype.UUID {
	f.t.Helper()
	var id pgtype.UUID
	if err := f.pool.QueryRow(f.t.Context(), "SELECT vocabulary_entry_id FROM practice_session_cards WHERE session_id=$1 AND initial_ordinal=$2", session, ordinal).Scan(&id); err != nil {
		f.t.Fatal(err)
	}
	return id
}

func TestPracticeVocabularyImportPostgres(t *testing.T) {
	ctx := t.Context()
	admin, schema := libraryTestDatabase(t)
	// Give the real importer, sync worker and Practice an empty vocabulary.
	imp := newImportSyncFixture(t, admin, schema)
	store := imp.store
	calendar, err := scheduler.NewCalendar("UTC")
	if err != nil {
		t.Fatal(err)
	}
	store.PracticeCalendar = calendar
	f := &lifecycleFixture{t, imp.pool, lifecycleRouter(t, imp.pool), imp.route.Spec}
	cfg := practice.DefaultConfig("zh-CN", practice.Custom)
	cfg.Direction, cfg.Size = practice.Mixed, "ALL"
	daily := practice.DefaultConfig("zh-CN", practice.Daily)
	daily.Direction = practice.Mixed
	check := func(eligible, newCards, allowance int) {
		t.Helper()
		p, err := store.PreviewPractice(ctx, cfg)
		if err != nil || p.EligibleCards != eligible {
			t.Fatal(p, err)
		}
		s, err := store.DailyPracticeSummary(ctx, daily, time.Now())
		if err != nil || s.EligibleNewCards != newCards || s.RemainingAllowance != allowance {
			t.Fatal(s, err)
		}
	}
	rows := []map[string]any{createRow(0, "缺少")}
	for i := 1; i <= 7; i++ {
		r := createRow(i, fmt.Sprintf("汉字%d", i))
		r["entry"].(map[string]any)["meaning"] = "character"
		rows = append(rows, r)
	}
	key, batch := fixtureUUID(), confirmBody(rows...)
	imp.item(t, fixtureUUID(), "zh-CN", "汉字1", true)
	receipt := imp.check(t, key, batch, 200)
	check(14, 10, 10)
	var total int
	if err := f.pool.QueryRow(ctx, `SELECT (SELECT count(*) FROM practice_cards)+(SELECT count(*) FROM practice_sessions)
		+(SELECT count(*) FROM practice_session_cards)+(SELECT count(*) FROM review_events)`).Scan(&total); err != nil || total != 0 {
		t.Fatal(total, err)
	}
	ko := cfg
	ko.Language = "ko-KR"
	if p, err := store.PreviewPractice(ctx, ko); err != nil || p.EligibleCards != 0 {
		t.Fatal(p, err)
	}
	word, err := store.FindVocabulary(ctx, "zh-CN", "汉字1")
	if err != nil || word == nil || word.Reading.Valid {
		t.Fatal(word, err)
	}
	acquired := "ACQUIRED"
	if _, err = store.BulkVocabulary(ctx, cfg.Language, []pgtype.UUID{word.ID}, &acquired); err != nil {
		t.Fatal(err)
	}
	check(12, 10, 10)
	id := f.sessionID()
	start := f.call("POST", "", fixtureUUID(), map[string]any{"sessionId": id, "config": map[string]any{
		"workflow": "CUSTOM", "languageCode": "zh-CN", "direction": "MIXED", "size": "ALL", "filters": map[string]any{"status": "ACQUIRED"}}}, 200)
	token := start["controllerToken"].(string)
	path := "/" + id
	revealed := f.call("POST", path+"/reveal", fixtureUUID(), attemptBody(start["session"].(map[string]any), token, ""), 200)["session"].(map[string]any)
	rated := f.call("POST", path+"/rate", fixtureUUID(), attemptBody(revealed, token, "AGAIN"), 200)["session"].(map[string]any)
	f.checkReviews(id, 1, 1, 1)
	check(12, 9, 9)
	snapshot := f.practiceSnapshot(id)
	// A real failed sync and retry must leave the selection and memory alone.
	f.exec(`CREATE FUNCTION fail_practice_sync() RETURNS trigger LANGUAGE plpgsql AS $$
		BEGIN RAISE EXCEPTION 'fault'; END $$;
		CREATE TRIGGER sync_fault BEFORE INSERT ON vocabulary_references FOR EACH ROW EXECUTE FUNCTION fail_practice_sync()`)
	stop := imp.startWorker(t)
	imp.replayState(t, key, batch, "FAILED")
	f.exec("DROP TRIGGER sync_fault ON vocabulary_references")
	imp.retry(t, receipt["importId"].(string), 200)
	imp.replayState(t, key, batch, "COMPLETED")
	stop()
	more := createRow(0, "新词")
	more["entry"].(map[string]any)["meaning"] = "new"
	imp.check(t, fixtureUUID(), confirmBody(more, updateRow(1, word.VocabularyEntry, map[string]any{"reading": "reading", "note": "updated"})), 200)
	check(14, 9, 9)
	if f.practiceSnapshot(id) != snapshot || !reflect.DeepEqual(f.call("GET", path, "", nil, 200), rated) {
		t.Fatal("sync, metadata or create changed session")
	}
	updated, err := store.GetVocabulary(ctx, word.ID)
	if err != nil || updated.Status != acquired {
		t.Fatal(updated, err)
	}
	var due time.Time
	if err := f.pool.QueryRow(ctx, "SELECT due_at FROM practice_cards WHERE vocabulary_entry_id=$1", word.ID).Scan(&due); err != nil {
		t.Fatal(err)
	}
	if s, err := store.DailyPracticeSummary(ctx, daily, due); err != nil || s.DueCards != 1 {
		t.Fatal(s, err)
	}
	// Fail after the batch and exclusions have both been applied.
	add := createRow(0, "新增")
	add["entry"].(map[string]any)["meaning"] = "added"
	change := confirmBody(add, updateRow(1, updated.VocabularyEntry, map[string]any{"meaning": nil}))
	requestKey := fixtureUUID()
	f.exec("ALTER TABLE vocabulary_import_executions ADD CONSTRAINT receipt_fault CHECK (false) NOT VALID")
	imp.check(t, requestKey, change, 503)
	f.exec("ALTER TABLE vocabulary_import_executions DROP CONSTRAINT receipt_fault")
	check(14, 9, 9)
	if f.practiceSnapshot(id) != snapshot || !reflect.DeepEqual(f.call("GET", path, "", nil, 200), rated) {
		t.Fatal("partial import")
	}
	imp.check(t, requestKey, change, 200)
	imp.check(t, requestKey, change, 200)
	check(16, 9, 9)
	terminal := f.call("GET", path, "", nil, 200)
	progress := terminal["progress"].(map[string]any)
	if terminal["status"] != "ENDED_EARLY" || terminal["version"] != 4. || terminal["undoAttemptId"] != nil ||
		progress["initialSize"] != 2. || progress["excludedInitial"] != 1. || progress["excludedRetries"] != 1. || progress["ratedInitial"] != 1. {
		t.Fatal(terminal)
	}
	f.checkReviews(id, 1, 1, 1)
	if s, err := store.DailyPracticeSummary(ctx, daily, due); err != nil || s.DueCards != 0 {
		t.Fatal(s, err)
	}
	if _, err := store.PatchVocabulary(ctx, queries.UpdateVocabularyParams{ID: word.ID, SetMeaning: true, Meaning: word.Meaning}, nil); err != nil {
		t.Fatal(err)
	}
	cfg.Status, cfg.MinimumFailures = acquired, 1
	if p, err := store.PreviewPractice(ctx, cfg); err != nil || p.EligibleCards != 1 {
		t.Fatal(p, err)
	}
	if err := store.DeleteVocabulary(ctx, word.ID); err != nil {
		t.Fatal(err)
	}
	f.checkReviews(id, 1, 0, 1)
	recreated := imp.word(t, word.Word)
	cfg.Status = "ALL"
	if p, err := store.PreviewPractice(ctx, cfg); err != nil || p.EligibleCards != 0 || recreated.ID == word.ID {
		t.Fatal(recreated.ID, p, err)
	}
}

func TestPracticeVocabularyChangesPostgres(t *testing.T) {
	f := newLifecycleFixture(t)
	store := persistence.Library{Pool: f.pool}
	ctx := t.Context()
	id, token, prompt := f.startReviews(3, "RECOGNITION")
	path := "/" + id
	first, second, third := f.selectedEntry(id, 0), f.selectedEntry(id, 1), f.selectedEntry(id, 2)
	revealed := f.call("POST", path+"/reveal", fixtureUUID(), attemptBody(prompt, token, ""), 200)["session"].(map[string]any)
	paused := f.call("POST", path+"/pause", fixtureUUID(), commandBody(2, token), 200)["session"].(map[string]any)
	status := "ACQUIRED"
	if _, err := store.BulkVocabulary(ctx, "zh-CN", []pgtype.UUID{first, second}, &status); err != nil {
		t.Fatal(err)
	}
	if _, err := store.PatchVocabulary(ctx, queries.UpdateVocabularyParams{ID: first, SetReading: true, SetNote: true}, &[]pgtype.UUID{}); err != nil {
		t.Fatal(err)
	}
	if !reflect.DeepEqual(f.call("GET", path, "", nil, 200), paused) {
		t.Fatal("metadata invalidated attempt")
	}
	name := pgtype.Text{String: fixtureUUID(), Valid: true}
	if _, err := store.PatchVocabulary(ctx, queries.UpdateVocabularyParams{ID: first, Word: name, NormalizedWordKey: name}, nil); err != nil {
		t.Fatal(err)
	}
	next := f.call("GET", path, "", nil, 200)
	if next["status"] != "PAUSED" || next["version"] != 4. || next["currentAttempt"].(map[string]any)["phase"] != "PROMPT" {
		t.Fatal(next)
	}
	f.checkConflict(path+"/rate", fixtureUUID(), attemptBody(revealed, token, "GOOD"), "VERSION_CONFLICT")
	if _, err := store.BulkVocabulary(ctx, "zh-CN", []pgtype.UUID{second, third}, nil); err != nil {
		t.Fatal(err)
	}
	ended := f.call("GET", path, "", nil, 200)
	if ended["status"] != "ENDED_EARLY" || ended["version"] != 5. || ended["progress"].(map[string]any)["excludedInitial"] != 3. {
		t.Fatal(ended)
	}
	f.checkReviews(id, 0, 0, 0)
}

func TestPracticeVocabularyRacePostgres(t *testing.T) {
	for _, op := range []string{"rate", "undo"} {
		t.Run(op, func(t *testing.T) {
			f := newLifecycleFixture(t)
			store := persistence.Library{Pool: f.pool}
			id, token, prompt := f.startReviews(1, "RECOGNITION")
			entry := f.selectedEntry(id, 0)
			path := "/" + id
			state := f.call("POST", path+"/reveal", fixtureUUID(), attemptBody(prompt, token, ""), 200)["session"].(map[string]any)
			body := attemptBody(state, token, "GOOD")
			if op == "undo" {
				state = f.call("POST", path+"/rate", fixtureUUID(), body, 200)["session"].(map[string]any)
				body = undoBody(state, token)
			}
			start := make(chan struct{})
			result := make(chan int, 1)
			go func() {
				<-start
				_, response := f.request("POST", path+"/"+op, fixtureUUID(), body)
				result <- response.Code
			}()
			close(start)
			_, err := store.PatchVocabulary(t.Context(), queries.UpdateVocabularyParams{ID: entry, SetMeaning: true}, nil)
			code := <-result
			if err != nil || code != 200 && code != 409 {
				t.Fatal(err, code)
			}
			terminal := f.call("GET", path, "", nil, 200)
			// Both serial orders are safe. Undo winning removes the effective
			// assessment before the edit excludes the reopened attempt.
			effective := op == "rate" && code == 200 || op == "undo" && code == 409
			if terminal["undoAttemptId"] != nil || terminal["currentAttempt"] != nil {
				t.Fatal(terminal)
			}
			switch {
			case effective:
				if terminal["status"] != "COMPLETED" {
					t.Fatal(terminal)
				}
				f.checkReviews(id, 1, 1, 1)
			case op == "undo":
				if terminal["status"] != "ENDED_EARLY" {
					t.Fatal(terminal)
				}
				f.checkReviews(id, 1, 0, 0)
			default:
				if terminal["status"] != "ENDED_EARLY" {
					t.Fatal(terminal)
				}
				f.checkReviews(id, 0, 0, 0)
			}
		})
	}
}

func TestPracticeVocabularySpacingPostgres(t *testing.T) {
	f := newLifecycleFixture(t)
	id, token, prompt := f.startReviews(5, "RECOGNITION")
	path := "/" + id
	state := f.assess(path, token, prompt, "AGAIN")
	state = f.assess(path, token, state, "GOOD")
	f.call("POST", path+"/undo", fixtureUUID(), undoBody(state, token), 200)
	store := persistence.Library{Pool: f.pool}
	if err := store.DeleteVocabulary(t.Context(), f.selectedEntry(id, 1)); err != nil {
		t.Fatal(err)
	}
	state = f.call("GET", path, "", nil, 200)
	for i := 0; i < 3; i++ {
		if state["currentAttempt"].(map[string]any)["kind"] != "INITIAL" {
			t.Fatal("revoked review supplied retry spacing", state)
		}
		state = f.assess(path, token, state, "GOOD")
	}
	if state["currentAttempt"].(map[string]any)["kind"] != "RETRY_1" {
		t.Fatal(state)
	}
	state = f.assess(path, token, state, "AGAIN")
	if state["status"] != "ENDED_EARLY" || state["progress"].(map[string]any)["ratedRetries"] != 1. {
		t.Fatal(state)
	}
}
