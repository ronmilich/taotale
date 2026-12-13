package httpapi

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"reflect"
	"strings"
	"testing"

	"github.com/getkin/kin-openapi/openapi3"
	"github.com/getkin/kin-openapi/routers"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"taotale/backend/internal/persistence"
	"taotale/backend/internal/persistence/queries"
	"taotale/backend/internal/practice/scheduler"
	"taotale/backend/internal/tts"
)

type lifecycleFixture struct {
	t    *testing.T
	pool *pgxpool.Pool
	api  http.Handler
	spec *openapi3.T
}

func newLifecycleFixture(t *testing.T) *lifecycleFixture {
	t.Helper()
	pool, _ := libraryTestDatabase(t)
	spec, err := openapi3.NewLoader().LoadFromFile("../../api/openapi.yaml")
	if err != nil {
		t.Fatal(err)
	}
	return &lifecycleFixture{t, pool, lifecycleRouter(t, pool), spec}
}

func lifecycleRouter(t *testing.T, pool *pgxpool.Pool) http.Handler {
	calendar, err := scheduler.NewCalendar("UTC")
	if err != nil {
		t.Fatal(err)
	}
	return Router(HealthChecks{}, slog.New(slog.DiscardHandler), "", nil, nil, tts.Mock{}, &persistence.Library{Pool: pool, PracticeCalendar: calendar})
}

func (f *lifecycleFixture) sessionID() string {
	id := fixtureUUID()
	f.t.Cleanup(func() {
		ctx := context.Background()
		err := pgx.BeginFunc(ctx, f.pool, func(tx pgx.Tx) error {
			for _, statement := range []string{"DELETE FROM practice_mutations WHERE session_id=$1", "DELETE FROM review_events WHERE session_id=$1",
				"DELETE FROM practice_session_cards WHERE session_id=$1", "DELETE FROM practice_sessions WHERE id=$1"} {
				if _, err := tx.Exec(ctx, statement, id); err != nil {
					return err
				}
			}
			return nil
		})
		if err != nil {
			f.t.Error(err)
		}
	})
	return id
}

func (f *lifecycleFixture) exec(query string, args ...any) {
	f.t.Helper()
	if _, err := f.pool.Exec(f.t.Context(), query, args...); err != nil {
		f.t.Fatal(err)
	}
}

// Isolate each Custom fixture with its own Library item, including in a populated database.
func (f *lifecycleFixture) config(lang string, n int) map[string]any {
	f.t.Helper()
	item := fixtureUUID()
	f.exec("INSERT INTO library_items (id,user_id,language_code) SELECT $1,id,$2 FROM users WHERE singleton", item, lang)
	f.exec(`WITH words AS (
        INSERT INTO vocabulary_entries(user_id,language_code,word,normalized_word_key,meaning,reading)
        SELECT u.id,$2,$1::text||n,$1::text||n,'meaning '||n,'reading' FROM users u,generate_series(1,$3::int) n WHERE singleton
        RETURNING user_id,language_code,id)
        INSERT INTO vocabulary_references(user_id,language_code,vocabulary_entry_id,library_item_id,manual_linked)
        SELECT user_id,language_code,id,$1::text::uuid,true FROM words`, item, lang, n)
	f.t.Cleanup(func() {
		ctx := context.Background()
		if _, err := f.pool.Exec(ctx, "DELETE FROM vocabulary_entries WHERE normalized_word_key LIKE $1", item+"%"); err != nil {
			f.t.Error(err)
		}
		if _, err := f.pool.Exec(ctx, "DELETE FROM library_items WHERE id=$1", item); err != nil {
			f.t.Error(err)
		}
	})
	return map[string]any{"languageCode": lang, "workflow": "CUSTOM", "direction": "MIXED", "size": "ALL", "filters": map[string]any{"libraryItemIds": []string{item}}}
}

func (f *lifecycleFixture) request(method, path, key string, body any) (*http.Request, *httptest.ResponseRecorder) {
	data, err := json.Marshal(body)
	if err != nil {
		panic(err)
	}
	req := httptest.NewRequest(method, "http://localhost/api/v1/practice/sessions"+path, bytes.NewReader(data))
	if body != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	if key != "" {
		req.Header.Set("Idempotency-Key", key)
	}
	res := httptest.NewRecorder()
	f.api.ServeHTTP(res, req)
	return req, res
}

func (f *lifecycleFixture) call(method, path, key string, body any, status int) map[string]any {
	f.t.Helper()
	req, res := f.request(method, path, key, body)
	parts := strings.Split(req.URL.Path, "/")
	if len(parts) > 5 && parts[5] != "current" {
		parts[5] = "{sessionId}"
	}
	route := strings.TrimPrefix(strings.Join(parts, "/"), "/api/v1")
	item := f.spec.Paths.Find(route)
	requireContractResponse(f.t, req, &routers.Route{Spec: f.spec, Path: route, PathItem: item, Operation: item.GetOperation(method)}, res, status)
	var result map[string]any
	if err := json.Unmarshal(res.Body.Bytes(), &result); err != nil {
		f.t.Fatal(err)
	}
	return result
}

func (f *lifecycleFixture) selection(id string) string {
	f.t.Helper()
	var snapshot string
	if err := f.pool.QueryRow(f.t.Context(), `SELECT coalesce(jsonb_agg(to_jsonb(c) ORDER BY initial_ordinal),'[]')::text
        FROM practice_session_cards c WHERE session_id=$1`, id).Scan(&snapshot); err != nil {
		f.t.Fatal(err)
	}
	return snapshot
}

func commandBody(version int, token string) map[string]any {
	return map[string]any{"expectedVersion": version, "controllerToken": token}
}

func TestPracticeLifecyclePostgres(t *testing.T) {
	f := newLifecycleFixture(t)
	cfg := f.config("zh-CN", 125)
	id, key := f.sessionID(), fixtureUUID()
	start := map[string]any{"sessionId": id, "config": cfg}
	f.call("GET", "/current", "", nil, 200)
	r := f.call("POST", "", key, start, 200)
	token := r["controllerToken"].(string)
	session := r["session"].(map[string]any)
	original := session["currentAttempt"]
	if session["progress"].(map[string]any)["initialSize"] != 250. || session["version"] != 1. || original == nil {
		t.Fatal(session)
	}
	snapshot := f.selection(id)
	if strings.Count(snapshot, `"initial_ordinal"`) != 250 {
		t.Fatal("session selection truncated")
	}
	var memories, reviews int
	if err := f.pool.QueryRow(t.Context(), `SELECT (SELECT count(*) FROM practice_cards p JOIN practice_session_cards c
        ON p.vocabulary_entry_id=c.vocabulary_entry_id WHERE c.session_id=$1),(SELECT count(*) FROM review_events WHERE session_id=$1)`, id).Scan(&memories, &reviews); err != nil || memories != 0 || reviews != 0 {
		t.Fatal(memories, reviews, err)
	}
	pauseKey := fixtureUUID()
	paused := f.call("POST", "/"+id+"/pause", pauseKey, commandBody(1, token), 200)
	if paused["session"].(map[string]any)["status"] != "PAUSED" {
		t.Fatal(paused)
	}
	// Use an independent application pool and router for recovery.
	other, err := pgxpool.NewWithConfig(t.Context(), f.pool.Config())
	if err != nil {
		t.Fatal(err)
	}
	defer other.Close()
	f.api = lifecycleRouter(t, other)
	replay := f.call("POST", "", key, start, 200)
	if replay["controllerToken"] != token || replay["appliedVersion"] != 1. || !reflect.DeepEqual(replay["session"], paused["session"]) {
		t.Fatal(replay)
	}
	current := f.call("GET", "/current", "", nil, 200)["session"].(map[string]any)
	if current["sessionId"] != id || current["status"] != "PAUSED" {
		t.Fatal(current)
	}
	read := f.call("GET", "/"+id+"?mutationKey="+pauseKey, "", nil, 200)
	if read["reconciliation"].(map[string]any)["appliedVersion"] != 2. || !reflect.DeepEqual(original, read["currentAttempt"]) {
		t.Fatal(read)
	}
	another := f.call("POST", "", fixtureUUID(), start, 200)
	if _, ok := another["controllerToken"]; ok {
		t.Fatal("new key acquired authority")
	}
	takeoverKey := fixtureUUID()
	takeover := map[string]any{"expectedVersion": 2, "expectedControllerEpoch": 1}
	next := f.call("POST", "/"+id+"/takeover", takeoverKey, takeover, 200)
	nextToken := next["controllerToken"].(string)
	if nextToken == token || next["session"].(map[string]any)["controllerEpoch"] != 2. {
		t.Fatal("takeover did not rotate authority")
	}
	if _, ok := f.call("POST", "", key, start, 200)["controllerToken"]; ok {
		t.Fatal("old Start recovered authority")
	}
	checkError := func(result map[string]any, code string) {
		t.Helper()
		if result["error"].(map[string]any)["code"] != code {
			t.Fatalf("want %s: %v", code, result)
		}
	}
	checkError(f.call("POST", "/"+id+"/resume", fixtureUUID(), commandBody(3, token), 409), "CONTROLLER_CONFLICT")
	checkError(f.call("POST", "/"+id+"/resume", fixtureUUID(), commandBody(2, nextToken), 409), "VERSION_CONFLICT")
	checkError(f.call("POST", "/"+id+"/end", pauseKey, commandBody(3, nextToken), 409), "IDEMPOTENCY_KEY_REUSED")
	checkError(f.call("POST", "/"+id+"/takeover", fixtureUUID(), map[string]any{"expectedVersion": 3, "expectedControllerEpoch": 1}, 409), "CONTROLLER_CONFLICT")
	if retry := f.call("POST", "/"+id+"/takeover", takeoverKey, takeover, 200); retry["controllerToken"] != nextToken {
		t.Fatal("lost takeover response")
	}
	if v := f.call("POST", "/"+id+"/resume", fixtureUUID(), commandBody(3, nextToken), 200)["appliedVersion"]; v != 4. {
		t.Fatal(v)
	}
	f.exec("UPDATE practice_sessions SET phase='REVEALED',version=version+1 WHERE id=$1", id)
	revealed := f.call("GET", "/"+id, "", nil, 200)["currentAttempt"].(map[string]any)
	if revealed["phase"] != "REVEALED" || revealed["attemptId"] != original.(map[string]any)["attemptId"] || revealed["answer"] == nil {
		t.Fatal(revealed)
	}
	f.call("POST", "/"+id+"/pause", fixtureUUID(), commandBody(5, nextToken), 200)
	resumed := f.call("POST", "/"+id+"/resume", fixtureUUID(), commandBody(6, nextToken), 200)
	if !reflect.DeepEqual(resumed["session"].(map[string]any)["currentAttempt"], revealed) || f.selection(id) != snapshot {
		t.Fatal("recovery changed queue or phase")
	}
	last := f.call("POST", "/"+id+"/takeover", fixtureUUID(), map[string]any{"expectedVersion": 7, "expectedControllerEpoch": 2}, 200)
	lastToken := last["controllerToken"].(string)
	if _, ok := f.call("POST", "/"+id+"/takeover", takeoverKey, takeover, 200)["controllerToken"]; ok {
		t.Fatal("obsolete takeover issued token")
	}
	endKey := fixtureUUID()
	end := commandBody(8, lastToken)
	ended := f.call("POST", "/"+id+"/end", endKey, end, 200)
	terminal := ended["session"].(map[string]any)
	if terminal["status"] != "ENDED_EARLY" || terminal["currentAttempt"] != nil || terminal["undoAttemptId"] != nil || terminal["version"] != 9. {
		t.Fatal(terminal)
	}
	checkError(f.call("POST", "/"+id+"/resume", fixtureUUID(), commandBody(9, lastToken), 409), "INVALID_SESSION_STATE")
	if f.call("GET", "/current", "", nil, 200)["session"] != nil {
		t.Fatal("ended session still occupied admission")
	}
	f.call("POST", "/"+id+"/close-results", fixtureUUID(), commandBody(9, lastToken), 200)
	result := f.call("POST", "/"+id+"/end", endKey, end, 200)
	if result["appliedVersion"] != 9. || result["session"].(map[string]any)["version"] != 10. {
		t.Fatal(result)
	}
	// Force expiry with the original duration intact, before running cleanup.
	f.exec("UPDATE practice_mutations SET created_at=now()-interval '8 days', expires_at=now()-interval '1 day' WHERE session_id=$1", id)
	read = f.call("GET", "/"+id+"?mutationKey="+endKey, "", nil, 200)
	if read["reconciliation"].(map[string]any)["appliedVersion"] != nil {
		t.Fatal("expired receipt reported as retained")
	}
	checkError(f.call("POST", "/"+id+"/end", endKey, end, 409), "VERSION_CONFLICT")
	if err := queries.New(f.pool).DeleteExpiredPracticeReceipts(t.Context()); err != nil {
		t.Fatal(err)
	}
	result = f.call("POST", "", key, start, 200)
	if result["appliedVersion"] != 1. || result["session"].(map[string]any)["status"] != "ENDED_EARLY" || result["controllerToken"] != nil {
		t.Fatal(result)
	}
	cfg["size"] = "10"
	checkError(f.call("POST", "", fixtureUUID(), start, 409), "IDEMPOTENCY_KEY_REUSED")
	f.call("POST", "/"+id+"/pause", fixtureUUID(), map[string]any{"expectedVersion": 10, "expectedControllerEpoch": 3}, 400)
	f.call("GET", "/"+id+"?mutationKey=bad", "", nil, 400)
	f.call("GET", "/"+fixtureUUID(), "", nil, 404)
}

func TestPracticeAdmissionRacePostgres(t *testing.T) {
	f := newLifecycleFixture(t)
	var starts [2]map[string]any
	for i, lang := range []string{"zh-CN", "ko-KR"} {
		starts[i] = map[string]any{"sessionId": f.sessionID(), "config": f.config(lang, 1)}
	}
	type response struct {
		i    int
		code int
		body string
	}
	ready := make(chan struct{})
	results := make(chan response, 2)
	for i := range starts {
		go func() {
			<-ready
			_, res := f.request("POST", "", fixtureUUID(), starts[i])
			results <- response{i, res.Code, res.Body.String()}
		}()
	}
	close(ready)
	a, b := <-results, <-results
	if a.code != 200 {
		a, b = b, a
	}
	if a.code != 200 || b.code != 409 || !strings.Contains(b.body, "SESSION_ALREADY_EXISTS") || strings.Contains(b.body, "controllerToken") {
		t.Fatal(a, b)
	}
	if f.selection(starts[b.i]["sessionId"].(string)) != "[]" {
		t.Fatal("loser retained selected rows")
	}
	var winner map[string]any
	if err := json.Unmarshal([]byte(a.body), &winner); err != nil {
		t.Fatal(err)
	}
	id := starts[a.i]["sessionId"].(string)
	body := commandBody(1, winner["controllerToken"].(string))
	key := fixtureUUID()
	for range 2 {
		go func() {
			_, r := f.request("POST", "/"+id+"/pause", key, body)
			results <- response{code: r.Code, body: r.Body.String()}
		}()
	}
	a, b = <-results, <-results
	if a.code != 200 || b.code != 200 || a.body != b.body {
		t.Fatal("concurrent same-key pause", a, b)
	}
}

func (f *lifecycleFixture) completeWithUndo(id string) {
	// Model M13's final rating with an open Undo checkpoint.
	f.exec(`INSERT INTO review_events(attempt_id,session_id,session_card_id,user_id,language_code,sequence,kind,reviewed_at,local_day,
        timezone_name,word,meaning,content_revision,original_rating,effective_rating,original_mutation_key,after_memory)
        SELECT s.current_attempt_id,s.id,c.id,s.user_id,s.language_code,1,'INITIAL',now(),CURRENT_DATE,'UTC',c.word,c.meaning,c.content_revision,
        'GOOD','GOOD',gen_random_uuid(),'{}' FROM practice_sessions s JOIN practice_session_cards c ON c.id=s.current_card_id WHERE s.id=$1`, id)
	f.exec(`UPDATE practice_sessions SET undo_attempt_id=current_attempt_id,undo_checkpoint='{}',status='COMPLETED',ended_at=now(),
        current_attempt_id=NULL,current_card_id=NULL,phase=NULL,attempt_kind=NULL,version=version+1 WHERE id=$1`, id)
	f.exec("UPDATE practice_session_cards SET pending_kind=NULL WHERE session_id=$1", id)
}

func TestPracticeAdmissionRollbackPostgres(t *testing.T) {
	f := newLifecycleFixture(t)
	cfg := f.config("zh-CN", 1)
	cfg["direction"] = "RECOGNITION"
	old, id := f.sessionID(), f.sessionID()
	oldStartKey := fixtureUUID()
	oldStart := map[string]any{"sessionId": old, "config": cfg}
	initial := f.call("POST", "", oldStartKey, oldStart, 200)
	f.completeWithUndo(old)
	start := map[string]any{"sessionId": id, "config": cfg}
	empty := f.config("zh-CN", 0)
	f.call("POST", "", fixtureUUID(), map[string]any{"sessionId": id, "config": empty}, 409)
	key := fixtureUUID()
	// Fail the final receipt insert after the Undo closure, session and card writes.
	f.exec(fmt.Sprintf("ALTER TABLE practice_mutations ADD CONSTRAINT m12_receipt_fault CHECK (key <> '%s'::uuid) NOT VALID", key))
	defer f.exec("ALTER TABLE practice_mutations DROP CONSTRAINT IF EXISTS m12_receipt_fault")
	f.call("POST", "", key, start, 503)
	oldState := f.call("GET", "/"+old, "", nil, 200)
	if oldState["version"] != 2. || oldState["undoAttemptId"] == nil || f.selection(id) != "[]" {
		t.Fatal("partial admission", oldState)
	}
	f.call("GET", "/"+id, "", nil, 404)
	f.exec("ALTER TABLE practice_mutations DROP CONSTRAINT m12_receipt_fault")
	admitted := f.call("POST", "", key, start, 200)
	closed := f.call("GET", "/"+old, "", nil, 200)
	if closed["version"] != 3. || closed["undoAttemptId"] != nil || closed["status"] != "COMPLETED" {
		t.Fatal(closed)
	}
	f.call("POST", "/"+old+"/resume", fixtureUUID(), commandBody(3, initial["controllerToken"].(string)), 409)
	// Recovery targets the original completed session even with another active.
	f.exec("DELETE FROM practice_mutations WHERE key=$1", oldStartKey)
	recovered := f.call("POST", "", oldStartKey, oldStart, 200)
	if recovered["appliedVersion"] != 1. || recovered["controllerToken"] != initial["controllerToken"] || !reflect.DeepEqual(recovered["session"], closed) {
		t.Fatal("expired Start lost its original outcome")
	}
	if r := f.call("GET", "/"+old+"?mutationKey="+oldStartKey, "", nil, 200); r["reconciliation"].(map[string]any)["appliedVersion"] != nil {
		t.Fatal("durable recovery renewed an expired receipt")
	}
	f.completeWithUndo(id)
	closeKey := fixtureUUID()
	closeBody := commandBody(2, admitted["controllerToken"].(string))
	result := f.call("POST", "/"+id+"/close-results", closeKey, closeBody, 200)
	terminal := result["session"].(map[string]any)
	if terminal["status"] != "COMPLETED" || terminal["undoAttemptId"] != nil || terminal["version"] != 3. {
		t.Fatal(terminal)
	}
	if replay := f.call("POST", "/"+id+"/close-results", closeKey, closeBody, 200); !reflect.DeepEqual(replay, result) {
		t.Fatal("closing results twice changed the outcome", replay)
	}
}
