package httpapi

import (
	"reflect"
	"strings"
	"testing"
	"time"

	"taotale/backend/internal/persistence"
	"taotale/backend/internal/practice"
	"taotale/backend/internal/practice/scheduler"
)

func undoBody(session map[string]any, token string) map[string]any {
	body := commandBody(int(session["version"].(float64)), token)
	body["attemptId"] = session["undoAttemptId"]
	return body
}

// Compare all direction-specific learning state, excluding the write fence.
func (f *lifecycleFixture) practiceSnapshot(id string) string {
	f.t.Helper()
	var snapshot string
	err := f.pool.QueryRow(f.t.Context(), `SELECT jsonb_agg(jsonb_build_array(
		to_jsonb(c),to_jsonb(m)-'version') ORDER BY initial_ordinal)::text
		FROM practice_session_cards c LEFT JOIN practice_cards m USING(vocabulary_entry_id,direction)
		WHERE c.session_id=$1`, id).Scan(&snapshot)
	if err != nil {
		f.t.Fatal(err)
	}
	return snapshot
}

func (f *lifecycleFixture) revealAndRate(n int, rating string) (string, string, map[string]any) {
	f.t.Helper()
	id, token, prompt := f.startReviews(n, "RECOGNITION")
	revealed := f.call("POST", "/"+id+"/reveal", fixtureUUID(), attemptBody(prompt, token, ""), 200)["session"].(map[string]any)
	rated := f.call("POST", "/"+id+"/rate", fixtureUUID(), attemptBody(revealed, token, rating), 200)["session"].(map[string]any)
	return id, token, rated
}

func TestPracticeUndoRecoveryPostgres(t *testing.T) {
	f := newLifecycleFixture(t)
	id, token, prompt := f.startReviews(2, "RECOGNITION")
	path := "/" + id
	revealed := f.call("POST", path+"/reveal", fixtureUUID(), attemptBody(prompt, token, ""), 200)["session"].(map[string]any)
	original, undo, correction := fixtureUUID(), fixtureUUID(), fixtureUUID()
	rate := attemptBody(revealed, token, "AGAIN")
	rated := f.call("POST", path+"/rate", original, rate, 200)["session"].(map[string]any)
	var at time.Time
	if err := f.pool.QueryRow(t.Context(), "SELECT reviewed_at FROM review_events WHERE session_id=$1", id).Scan(&at); err != nil {
		t.Fatal(err)
	}
	calendar, err := scheduler.NewCalendar("UTC")
	if err != nil {
		t.Fatal(err)
	}
	store := persistence.Library{Pool: f.pool, PracticeCalendar: calendar}
	allowance := func(want int) {
		t.Helper()
		summary, err := store.DailyPracticeSummary(t.Context(), practice.DefaultConfig("zh-CN", practice.Daily), at)
		if err != nil || summary.RemainingAllowance != want {
			t.Fatal(want, summary, err)
		}
	}
	allowance(9)
	body := undoBody(rated, token)
	f.call("POST", path+"/undo", undo, rate, 400)
	f.checkConflict(path+"/undo", undo, attemptBody(rated, token, ""), "ATTEMPT_CONFLICT")
	f.checkConflict(path+"/undo", original, body, "IDEMPOTENCY_KEY_REUSED")
	f.call("POST", path+"/undo", undo, body, 200)
	f.api = lifecycleRouter(t, f.pool)
	restored := f.call("GET", path+"?mutationKey="+undo, "", nil, 200)
	if restored["reconciliation"].(map[string]any)["appliedVersion"] != 4. {
		t.Fatal(restored)
	}
	delete(restored, "reconciliation")
	revealed["version"] = 4.
	if !reflect.DeepEqual(restored, revealed) {
		t.Fatal("lost Undo response", restored)
	}
	allowance(10)
	f.checkReviews(id, 1, 0, 0)
	f.checkConflict(path+"/undo", fixtureUUID(), attemptBody(restored, token, ""), "UNDO_NOT_AVAILABLE")
	for _, replay := range []struct {
		op, key string
		input   map[string]any
		version float64
	}{{"/rate", original, rate, 3}, {"/undo", undo, body, 4}} {
		result := f.call("POST", path+replay.op, replay.key, replay.input, 200)
		if result["appliedVersion"] != replay.version || !reflect.DeepEqual(result["session"], restored) {
			t.Fatal(result)
		}
	}
	f.exec("UPDATE practice_mutations SET created_at=now()-interval '8 days', expires_at=now()-interval '1 day' WHERE session_id=$1", id)
	f.checkConflict(path+"/rate", original, rate, "VERSION_CONFLICT")
	f.checkConflict(path+"/undo", undo, body, "VERSION_CONFLICT")
	revised := attemptBody(restored, token, "EASY")
	f.checkConflict(path+"/rate", original, revised, "IDEMPOTENCY_KEY_REUSED")
	next := f.call("POST", path+"/rate", correction, revised, 200)["session"].(map[string]any)
	if next["version"] != 5. || next["progress"].(map[string]any)["pendingRetries"] != 0. ||
		!reflect.DeepEqual(next["currentAttempt"], rated["currentAttempt"]) {
		t.Fatal(next)
	}
	allowance(9)
	f.checkReviews(id, 1, 1, 1)
	f.exec("DELETE FROM practice_mutations WHERE session_id=$1", id)
	f.checkConflict(path+"/rate", correction, revised, "VERSION_CONFLICT")
	for _, check := range []struct {
		key     string
		version float64
		rating  any
	}{{original, 3, "AGAIN"}, {undo, 4, nil}, {correction, 5, "EASY"}} {
		outcome := f.call("GET", path+"?mutationKey="+check.key, "", nil, 200)["reconciliation"].(map[string]any)
		want := map[string]any{"mutationKey": check.key, "appliedVersion": nil}
		if check.key == original {
			want["originalAttemptId"], want["originalRating"] = rate["attemptId"], check.rating
		} else {
			want["correction"] = map[string]any{"attemptId": rate["attemptId"], "rating": check.rating, "version": check.version}
		}
		if !reflect.DeepEqual(outcome, want) {
			t.Fatal(outcome, want)
		}
	}
	// A second correction must append to the original lineage without changing the time.
	again := f.call("POST", path+"/undo", fixtureUUID(), undoBody(next, token), 200)["session"].(map[string]any)
	f.call("POST", path+"/rate", fixtureUUID(), attemptBody(again, token, "HARD"), 200)
	var valid bool
	err = f.pool.QueryRow(t.Context(), `SELECT original_rating='AGAIN' AND original_mutation_key=$2
		AND reviewed_at=$3 AND effective_rating='HARD' AND jsonb_array_length(corrections)=4
		AND corrections->0->>'previousRating'='AGAIN' AND corrections->0->'afterMemory'='null'::jsonb
		AND corrections->1->>'rating'='EASY' AND corrections->1->'afterMemory'=corrections->2->'beforeMemory'
		AND corrections->2->>'previousRating'='EASY' AND corrections->3->'afterMemory'=after_memory
		AND (corrections->3->>'at')::timestamptz>reviewed_at AND (after_memory->>'lastReview')::timestamptz=reviewed_at
		FROM review_events WHERE session_id=$1`, id, original, at).Scan(&valid)
	if err != nil || !valid {
		t.Fatal("correction lineage", err)
	}
}

func TestPracticeUndoWindowPostgres(t *testing.T) {
	for _, boundary := range []string{"reveal", "end", "close-results", "start"} {
		t.Run(boundary, func(t *testing.T) {
			f := newLifecycleFixture(t)
			n := 2
			if boundary == "close-results" || boundary == "start" {
				n = 1
			}
			id, token, rated := f.revealAndRate(n, "GOOD")
			path := "/" + id
			body := undoBody(rated, token)
			switch boundary {
			case "reveal":
				f.call("POST", path+"/reveal", fixtureUUID(), attemptBody(rated, token, ""), 200)
			case "start":
				f.startReviews(1, "RECOGNITION")
			default:
				f.call("POST", path+"/"+boundary, fixtureUUID(), commandBody(3, token), 200)
			}
			body["expectedVersion"] = 4
			f.checkConflict(path+"/undo", fixtureUUID(), body, "UNDO_NOT_AVAILABLE")
			f.checkReviews(id, 1, 1, 1)
			state := f.call("GET", path, "", nil, 200)
			if state["version"] != 4. || state["undoAttemptId"] != nil || boundary == "end" && state["status"] != "ENDED_EARLY" {
				t.Fatal(state)
			}
		})
	}
}

func TestPracticeUndoFinalPostgres(t *testing.T) {
	f := newLifecycleFixture(t)
	id, token, rated := f.revealAndRate(1, "AGAIN")
	path := "/" + id
	f.api = lifecycleRouter(t, f.pool)
	if rated["status"] != "COMPLETED" || !reflect.DeepEqual(rated, f.call("GET", path, "", nil, 200)) {
		t.Fatal(rated)
	}
	taken := f.call("POST", path+"/takeover", fixtureUUID(), map[string]any{"expectedVersion": 3, "expectedControllerEpoch": 1}, 200)
	state := taken["session"].(map[string]any)
	f.checkConflict(path+"/undo", fixtureUUID(), undoBody(state, token), "CONTROLLER_CONFLICT")
	token = taken["controllerToken"].(string)
	body, key := undoBody(state, token), fixtureUUID()
	restored := f.call("POST", path+"/undo", key, body, 200)["session"].(map[string]any)
	current := f.call("GET", "/current", "", nil, 200)["session"].(map[string]any)
	if current["sessionId"] != id || restored["controllerEpoch"] != 2. || restored["version"] != 5. ||
		restored["status"] != "ACTIVE" || restored["currentAttempt"].(map[string]any)["phase"] != "REVEALED" ||
		restored["currentAttempt"].(map[string]any)["attemptId"] != body["attemptId"] {
		t.Fatal(restored, current)
	}
	f.checkConflict("", fixtureUUID(), map[string]any{"sessionId": f.sessionID(), "config": f.config("ko-KR", 1)}, "SESSION_ALREADY_EXISTS")
	f.call("POST", path+"/pause", fixtureUUID(), commandBody(5, token), 200)
	resumed := f.call("POST", path+"/resume", fixtureUUID(), commandBody(6, token), 200)["session"].(map[string]any)
	final := f.call("POST", path+"/rate", fixtureUUID(), attemptBody(resumed, token, "GOOD"), 200)["session"].(map[string]any)
	if final["status"] != "COMPLETED" || final["version"] != 8. || final["undoAttemptId"] != body["attemptId"] ||
		final["currentAttempt"] != nil || f.call("GET", "/current", "", nil, 200)["session"] != nil {
		t.Fatal(final)
	}
	replay := f.call("POST", path+"/undo", key, body, 200)
	if replay["appliedVersion"] != 5. || !reflect.DeepEqual(replay["session"], final) {
		t.Fatal(replay)
	}
	f.checkReviews(id, 1, 1, 1)
}

func TestPracticeUndoAdmissionRacePostgres(t *testing.T) {
	f := newLifecycleFixture(t)
	id, token, rated := f.revealAndRate(1, "GOOD")
	next := f.sessionID()
	start := map[string]any{"sessionId": next, "config": f.config("ko-KR", 1)}
	undo := undoBody(rated, token)
	ready := make(chan struct{})
	result := make(chan int, 1)
	go func() {
		<-ready
		_, r := f.request("POST", "/"+id+"/undo", fixtureUUID(), undo)
		result <- r.Code
	}()
	close(ready)
	_, admission := f.request("POST", "", fixtureUUID(), start)
	undoStatus := <-result
	current := f.call("GET", "/current", "", nil, 200)["session"].(map[string]any)
	switch {
	case undoStatus == 200 && admission.Code == 409 && current["sessionId"] == id:
		f.checkReviews(id, 1, 0, 0)
	case undoStatus == 409 && admission.Code == 200 && current["sessionId"] == next:
		f.checkReviews(id, 1, 1, 1)
	default:
		t.Fatal(undoStatus, admission.Code, current)
	}
}

func TestPracticeUndoContentPostgres(t *testing.T) {
	for _, phase := range []string{"undo", "rate"} {
		t.Run(phase, func(t *testing.T) {
			f := newLifecycleFixture(t)
			id, token, rated := f.revealAndRate(1, "AGAIN")
			path := "/" + id
			const entry = " WHERE id=(SELECT vocabulary_entry_id FROM practice_session_cards WHERE session_id=$1)"
			f.exec("UPDATE vocabulary_entries SET reading='updated', status='ACQUIRED'"+entry, id)
			body := undoBody(rated, token)
			want := 1
			if phase == "rate" {
				restored := f.call("POST", path+"/undo", fixtureUUID(), body, 200)["session"].(map[string]any)
				body = attemptBody(restored, token, "GOOD")
				want = 0
			}
			before := f.call("GET", path, "", nil, 200)
			// Hold the edit open until the command reaches the live vocabulary lock.
			tx, err := f.pool.Begin(t.Context())
			if err != nil {
				t.Fatal(err)
			}
			defer tx.Rollback(t.Context())
			if _, err := tx.Exec(t.Context(), "UPDATE vocabulary_entries SET meaning=NULL"+entry, id); err != nil {
				t.Fatal(err)
			}
			result := make(chan string, 1)
			go func() {
				_, res := f.request("POST", path+"/"+phase, fixtureUUID(), body)
				result <- res.Body.String()
			}()
			deadline := time.Now().Add(5 * time.Second)
			for {
				var waiting bool
				if err := tx.QueryRow(t.Context(), `SELECT EXISTS(SELECT 1 FROM pg_locks
					WHERE NOT granted AND pg_backend_pid()=ANY(pg_blocking_pids(pid)))`).Scan(&waiting); err != nil {
					t.Fatal(err)
				}
				if waiting {
					break
				}
				if time.Now().After(deadline) {
					t.Fatal("command did not wait for the edit")
				}
				time.Sleep(5 * time.Millisecond)
			}
			if err := tx.Commit(t.Context()); err != nil {
				t.Fatal(err)
			}
			if response := <-result; !strings.Contains(response, "VOCABULARY_CHANGED") {
				t.Fatal(response)
			}
			f.checkReviews(id, 1, want, want)
			f.exec("DELETE FROM vocabulary_entries"+entry, id)
			f.checkConflict(path+"/"+phase, fixtureUUID(), body, "VOCABULARY_CHANGED")
			f.checkReviews(id, 1, 0, want)
			if !reflect.DeepEqual(before, f.call("GET", path, "", nil, 200)) {
				t.Fatal("conflict changed the correction target")
			}
		})
	}
}

func TestPracticeUndoInvalidCheckpointPostgres(t *testing.T) {
	f := newLifecycleFixture(t)
	id, token, rated := f.revealAndRate(1, "EASY")
	path := "/" + id + "/undo"
	body := undoBody(rated, token)
	f.exec(`UPDATE practice_cards SET version=version+1 WHERE vocabulary_entry_id IN
		(SELECT vocabulary_entry_id FROM practice_session_cards WHERE session_id=$1)`, id)
	f.checkConflict(path, fixtureUUID(), body, "SCHEDULER_STATE_INVALID")
	f.exec(`UPDATE practice_sessions SET undo_checkpoint='{"version":2}', version=version+1 WHERE id=$1`, id)
	body["expectedVersion"] = 4
	f.checkConflict(path, fixtureUUID(), body, "UNDO_NOT_AVAILABLE")
	f.checkReviews(id, 1, 1, 1)
}

func TestPracticeUndoRollbackPostgres(t *testing.T) {
	f := newLifecycleFixture(t)
	id, token, rated := f.revealAndRate(2, "AGAIN")
	path := "/" + id
	f.call("POST", path+"/pause", fixtureUUID(), commandBody(3, token), 200)
	body := undoBody(rated, token)
	body["expectedVersion"] = 4
	f.checkConflict(path+"/undo", fixtureUUID(), body, "INVALID_SESSION_STATE")
	resumed := f.call("POST", path+"/resume", fixtureUUID(), commandBody(4, token), 200)["session"].(map[string]any)
	if resumed["undoAttemptId"] != rated["undoAttemptId"] {
		t.Fatal(resumed)
	}
	f.exec(`CREATE FUNCTION m14_fail_commit() RETURNS trigger LANGUAGE plpgsql AS $$
	BEGIN RAISE EXCEPTION 'M14 fault'; END $$`)
	defer f.exec("DROP FUNCTION m14_fail_commit()")
	for _, phase := range []string{"undo", "rate"} {
		state := f.call("GET", path, "", nil, 200)
		body, key := undoBody(state, token), fixtureUUID()
		if phase == "rate" {
			body = attemptBody(state, token, "HARD")
		}
		snapshot := f.practiceSnapshot(id)
		func() {
			f.exec(`CREATE CONSTRAINT TRIGGER m14_fault AFTER INSERT ON practice_mutations DEFERRABLE INITIALLY DEFERRED
				FOR EACH ROW EXECUTE FUNCTION m14_fail_commit()`)
			defer f.exec("DROP TRIGGER m14_fault ON practice_mutations")
			f.call("POST", path+"/"+phase, key, body, 503)
		}()
		if !reflect.DeepEqual(state, f.call("GET", path, "", nil, 200)) || snapshot != f.practiceSnapshot(id) {
			t.Fatal("partial commit", phase)
		}
		outcome := f.call("GET", path+"?mutationKey="+key, "", nil, 200)["reconciliation"].(map[string]any)
		if outcome["appliedVersion"] != nil || outcome["correction"] != nil {
			t.Fatal(outcome)
		}
		f.call("POST", path+"/"+phase, key, body, 200)
	}
	f.checkReviews(id, 1, 1, 1)
}
