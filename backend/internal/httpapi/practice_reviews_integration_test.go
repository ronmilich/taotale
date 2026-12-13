package httpapi

import (
	"encoding/json"
	"fmt"
	"reflect"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgtype"
	"taotale/backend/internal/persistence"
	"taotale/backend/internal/practice"
	"taotale/backend/internal/practice/scheduler"
)

func (f *lifecycleFixture) startReviews(n int, direction string) (string, string, map[string]any) {
	f.t.Helper()
	cfg := f.config("zh-CN", n)
	cfg["direction"] = direction
	id := f.sessionID()
	start := f.call("POST", "", fixtureUUID(), map[string]any{"sessionId": id, "config": cfg}, 200)
	return id, start["controllerToken"].(string), start["session"].(map[string]any)
}

func attemptBody(session map[string]any, token, rating string) map[string]any {
	body := commandBody(int(session["version"].(float64)), token)
	body["attemptId"] = session["currentAttempt"].(map[string]any)["attemptId"]
	if rating != "" {
		body["rating"] = rating
	}
	return body
}

func (f *lifecycleFixture) checkConflict(path, key string, body map[string]any, code string) {
	f.t.Helper()
	res := f.call("POST", path, key, body, 409)
	if res["error"].(map[string]any)["code"] != code {
		f.t.Fatalf("wanted %s, got %v", code, res)
	}
}

func (f *lifecycleFixture) checkReviews(id string, events, memories, introductions int) {
	f.t.Helper()
	var actual [3]int
	err := f.pool.QueryRow(f.t.Context(), `SELECT count(*),
		(SELECT count(*) FROM practice_cards m JOIN practice_session_cards c
		 ON (m.vocabulary_entry_id,m.direction)=(c.vocabulary_entry_id,c.direction) WHERE c.session_id=$1),
		count(*) FILTER (WHERE previous_review_at IS NULL AND effective_rating IS NOT NULL)
		FROM review_events WHERE session_id=$1`, id).Scan(&actual[0], &actual[1], &actual[2])
	if err != nil || actual != [3]int{events, memories, introductions} {
		f.t.Fatalf("events, memories, introductions: %v, %v", actual, err)
	}
}

func TestPracticeReviewRecoveryPostgres(t *testing.T) {
	f := newLifecycleFixture(t)
	id, token, prompt := f.startReviews(1, "MIXED")
	path := "/" + id
	reveal, rate := path+"/reveal", path+"/rate"
	revealKey, rateKey := fixtureUUID(), fixtureUUID()
	body := attemptBody(prompt, token, "")
	f.checkConflict(rate, fixtureUUID(), attemptBody(prompt, token, "GOOD"), "REVEAL_REQUIRED")
	f.checkConflict(reveal, fixtureUUID(), attemptBody(prompt, fixtureUUID(), ""), "CONTROLLER_CONFLICT")
	wrong := attemptBody(prompt, token, "")
	wrong["attemptId"] = fixtureUUID()
	f.checkConflict(reveal, fixtureUUID(), wrong, "ATTEMPT_CONFLICT")
	f.call("POST", reveal, fixtureUUID(), attemptBody(prompt, token, "GOOD"), 400)
	f.call("POST", rate, fixtureUUID(), body, 400)
	f.call("POST", rate, fixtureUUID(), attemptBody(prompt, token, "good"), 400)
	// Discard a successful response, then recover from a new router.
	f.call("POST", reveal, revealKey, body, 200)
	f.api = lifecycleRouter(t, f.pool)
	revealed := f.call("GET", path, "", nil, 200)
	if revealed["currentAttempt"].(map[string]any)["phase"] != "REVEALED" || revealed["version"] != 2. {
		t.Fatal(revealed)
	}
	f.checkReviews(id, 0, 0, 0)
	f.checkConflict(reveal, fixtureUUID(), attemptBody(revealed, token, ""), "INVALID_SESSION_STATE")
	wrong = attemptBody(revealed, token, "EASY")
	wrong["attemptId"] = fixtureUUID()
	f.checkConflict(rate, fixtureUUID(), wrong, "ATTEMPT_CONFLICT")
	rating := attemptBody(revealed, token, "AGAIN")
	f.checkConflict(rate, revealKey, rating, "IDEMPOTENCY_KEY_REUSED")
	f.checkConflict(rate, fixtureUUID(), attemptBody(revealed, fixtureUUID(), "GOOD"), "CONTROLLER_CONFLICT")

	// Duplicates using one key must agree. A competing key may win once.
	type result struct {
		key    string
		status int
		body   string
	}
	results := make(chan result, 3)
	ready := make(chan struct{})
	for _, key := range []string{rateKey, rateKey, fixtureUUID()} {
		go func() {
			<-ready
			_, r := f.request("POST", rate, key, rating)
			results <- result{key, r.Code, r.Body.String()}
		}()
	}
	close(ready)
	var winner, response string
	for range 3 {
		r := <-results
		if r.status == 200 {
			if winner != "" && (winner != r.key || response != r.body) {
				t.Fatal("competing writes", r)
			}
			winner, response = r.key, r.body
		} else if r.status != 409 {
			t.Fatal(r)
		}
	}
	if winner == "" {
		t.Fatal("no rating committed")
	}
	f.checkReviews(id, 1, 1, 1)
	next := f.call("GET", path+"?mutationKey="+winner, "", nil, 200)
	if next["reconciliation"].(map[string]any)["appliedVersion"] != 3. || next["undoAttemptId"] != rating["attemptId"] ||
		next["currentAttempt"].(map[string]any)["phase"] != "PROMPT" ||
		next["currentAttempt"].(map[string]any)["direction"] == prompt["currentAttempt"].(map[string]any)["direction"] {
		t.Fatal(next)
	}
	f.checkConflict(rate, winner, attemptBody(revealed, token, "HARD"), "IDEMPOTENCY_KEY_REUSED")
	f.checkConflict(rate, fixtureUUID(), rating, "VERSION_CONFLICT")
	second := f.call("POST", reveal, fixtureUUID(), attemptBody(next, token, ""), 200)["session"].(map[string]any)
	if second["undoAttemptId"] != nil {
		t.Fatal("reveal left Undo open")
	}
	for _, replay := range []struct {
		path, key string
		body      map[string]any
		version   float64
	}{
		{reveal, revealKey, body, 2}, {rate, winner, rating, 3},
	} {
		r := f.call("POST", replay.path, replay.key, replay.body, 200)
		if r["appliedVersion"] != replay.version || !reflect.DeepEqual(r["session"], second) {
			t.Fatal(r)
		}
	}
	f.exec("UPDATE practice_mutations SET created_at=now()-interval '8 days', expires_at=now()-interval '1 day' WHERE session_id=$1", id)
	f.checkConflict(rate, winner, rating, "VERSION_CONFLICT")
	f.checkConflict(reveal, revealKey, body, "VERSION_CONFLICT")
	f.exec("DELETE FROM practice_mutations WHERE session_id=$1", id)
	outcome := f.call("GET", path+"?mutationKey="+winner, "", nil, 200)["reconciliation"].(map[string]any)
	if outcome["appliedVersion"] != nil || outcome["originalAttemptId"] != rating["attemptId"] || outcome["originalRating"] != "AGAIN" {
		t.Fatal(outcome)
	}
	f.checkConflict(rate, winner, rating, "VERSION_CONFLICT")
	f.checkReviews(id, 1, 1, 1)
	terminal := f.call("POST", rate, fixtureUUID(), attemptBody(second, token, "HARD"), 200)["session"].(map[string]any)
	if terminal["status"] != "COMPLETED" || terminal["currentAttempt"] != nil || terminal["undoAttemptId"] == nil ||
		terminal["progress"].(map[string]any)["pendingRetries"] != 0. {
		t.Fatal(terminal)
	}
	f.checkReviews(id, 2, 2, 2)
}

func TestPracticeReviewRollbackPostgres(t *testing.T) {
	f := newLifecycleFixture(t)
	id, token, prompt := f.startReviews(2, "RECOGNITION")
	path := "/" + id
	revealed := f.call("POST", path+"/reveal", fixtureUUID(), attemptBody(prompt, token, ""), 200)["session"].(map[string]any)
	key, body := fixtureUUID(), attemptBody(revealed, token, "AGAIN")
	snapshot := f.selection(id)
	f.exec(`CREATE FUNCTION m13_fail_write() RETURNS trigger LANGUAGE plpgsql AS $$
	BEGIN RAISE EXCEPTION 'M13 fault'; END $$`)
	defer f.exec("DROP FUNCTION m13_fail_write()")
	for _, stage := range []struct{ table, timing string }{
		{"review_events", "AFTER INSERT"}, {"practice_cards", "AFTER INSERT"},
		{"practice_session_cards", "AFTER UPDATE"}, {"practice_sessions", "AFTER UPDATE"},
		{"practice_mutations", "AFTER INSERT"}, {"practice_mutations", "COMMIT"},
	} {
		t.Run(stage.table+" "+stage.timing, func(t *testing.T) {
			f := &lifecycleFixture{t: t, pool: f.pool, api: f.api, spec: f.spec}
			trigger := fmt.Sprintf("CREATE TRIGGER m13_fault %s ON %s", stage.timing, stage.table)
			if stage.timing == "COMMIT" {
				trigger = "CREATE CONSTRAINT TRIGGER m13_fault AFTER INSERT ON practice_mutations DEFERRABLE INITIALLY DEFERRED"
			}
			f.exec(trigger + " FOR EACH ROW EXECUTE FUNCTION m13_fail_write()")
			defer f.exec("DROP TRIGGER m13_fault ON " + stage.table)
			f.call("POST", path+"/rate", key, body, 503)
			read := f.call("GET", path+"?mutationKey="+key, "", nil, 200)
			if read["reconciliation"].(map[string]any)["appliedVersion"] != nil {
				t.Fatal("receipt survived rollback")
			}
			delete(read, "reconciliation")
			if !reflect.DeepEqual(read, revealed) || f.selection(id) != snapshot {
				t.Fatal("partial rating", read)
			}
			f.checkReviews(id, 0, 0, 0)
		})
	}
	next := f.call("POST", path+"/rate", key, body, 200)["session"].(map[string]any)
	f.checkReviews(id, 1, 1, 1)
	f.exec("CREATE TRIGGER m13_fault AFTER INSERT ON practice_mutations FOR EACH ROW EXECUTE FUNCTION m13_fail_write()")
	defer f.exec("DROP TRIGGER m13_fault ON practice_mutations")
	f.call("POST", path+"/reveal", fixtureUUID(), attemptBody(next, token, ""), 503)
	if read := f.call("GET", path, "", nil, 200); !reflect.DeepEqual(read, next) || read["undoAttemptId"] == nil {
		t.Fatal("failed reveal closed Undo", read)
	}
}

func TestPracticeReviewQueuePostgres(t *testing.T) {
	testPracticeReviewQueue(t, false)
}

func TestPracticeUndoQueuePostgres(t *testing.T) {
	testPracticeReviewQueue(t, true)
}

func testPracticeReviewQueue(t *testing.T, correct bool) {
	f := newLifecycleFixture(t)
	id, token, session := f.startReviews(10, "MIXED")
	var selected []struct {
		Entry     string `json:"vocabulary_entry_id"`
		Direction string `json:"direction"`
	}
	if err := json.Unmarshal([]byte(f.selection(id)), &selected); err != nil {
		t.Fatal(err)
	}
	cards := make([]practice.Card, len(selected))
	for i, row := range selected {
		cards[i] = practice.Card{EntryID: row.Entry, Direction: row.Direction}
	}
	sessionID, _ := parseID(id)
	queue, err := practice.NewQueue(sessionID, cards)
	if err != nil {
		t.Fatal(err)
	}
	ratings := []string{"", "AGAIN", "HARD", "GOOD", "EASY"}
	memory := make(map[practice.Card]scheduler.Memory)
	var retries, second int
	for step := 1; step <= 2*len(cards); step++ {
		attempt, ok := queue.Current()
		if !ok {
			break
		}
		current := session["currentAttempt"].(map[string]any)
		if current["attemptId"] != attempt.ID.String() || current["kind"] != string(attempt.Kind) || current["direction"] != attempt.Card.Direction {
			t.Fatal(step, current, attempt)
		}
		path := "/" + id
		session = f.call("POST", path+"/reveal", fixtureUUID(), attemptBody(session, token, ""), 200)["session"].(map[string]any)
		rating := scheduler.Again
		if attempt.Kind != practice.Initial {
			retries++
			if attempt.Kind == practice.Retry2 {
				second++
			}
		} else if attempt.Ordinal%4 == 0 {
			rating = scheduler.Hard + scheduler.Rating((attempt.Ordinal/4)%3)
		}
		original := rating
		if correct {
			// Reverse the opposite outcome at every slot, including both retry tiers.
			original = scheduler.Again
			if rating == scheduler.Again {
				original = scheduler.Easy
			}
			snapshot := f.practiceSnapshot(id)
			rated := f.call("POST", path+"/rate", fixtureUUID(), attemptBody(session, token, ratings[original]), 200)["session"].(map[string]any)
			restored := f.call("POST", path+"/undo", fixtureUUID(), undoBody(rated, token), 200)["session"].(map[string]any)
			session["version"] = session["version"].(float64) + 2
			if !reflect.DeepEqual(restored, session) || f.practiceSnapshot(id) != snapshot {
				t.Fatal("Undo did not restore queue, exposure, memory or progress", step, attempt, restored)
			}
			session = restored
		}
		key := fixtureUUID()
		command := attemptBody(session, token, ratings[rating])
		session = f.call("POST", path+"/rate", key, command, 200)["session"].(map[string]any)
		if err := queue.Rate(attempt.ID, rating); err != nil {
			t.Fatal(err)
		}
		p := queue.Progress()
		progress := session["progress"].(map[string]any)
		if session["status"] != string(queue.Status()) || progress["ratedInitial"] != float64(p.RatedInitial) ||
			progress["ratedRetries"] != float64(p.RatedRetries) || progress["pendingRetries"] != float64(p.PendingRetries) ||
			session["undoAttemptId"] != attempt.ID.String() {
			t.Fatal(step, p, session)
		}

		var at time.Time
		var before, after []byte
		var contextOK bool
		err := f.pool.QueryRow(t.Context(), `SELECT reviewed_at,before_memory,after_memory,
			(e.original_rating=$3 AND e.effective_rating=$4 AND e.sequence=$5 AND s.next_sequence=e.sequence+1
			AND coalesce(e.corrections->-1->>'mutationKey',e.original_mutation_key::text)=$2 AND local_day=(reviewed_at AT TIME ZONE 'UTC')::date
			AND e.timezone_name='UTC' AND m.last_review_at=e.reviewed_at AND m.stability=(after_memory->>'stability')::float8
			AND m.due_at=(after_memory->>'due')::timestamptz AND e.word=c.word AND e.meaning=c.meaning
			AND r.attempt_id=e.attempt_id AND s.undo_checkpoint->>'memoryVersion'=m.version::text)
			FROM review_events e JOIN practice_session_cards c ON c.id=e.session_card_id
			JOIN practice_cards m USING(vocabulary_entry_id,direction)
			JOIN practice_mutations r ON r.key::text=$2 JOIN practice_sessions s ON s.id=e.session_id
			WHERE e.attempt_id=$1`, attempt.ID, key, ratings[original], ratings[rating], step).Scan(&at, &before, &after, &contextOK)
		if err != nil || !contextOK {
			t.Fatal(err, contextOK)
		}
		var prior *scheduler.Memory
		if m, exists := memory[attempt.Card]; exists {
			prior = &m
		}
		var recorded *scheduler.Memory
		if before != nil {
			if err := json.Unmarshal(before, &recorded); err != nil {
				t.Fatal(err)
			}
		}
		if !reflect.DeepEqual(prior, recorded) {
			t.Fatal("prior memory", prior, recorded)
		}
		want, err := scheduler.Review(prior, rating, at)
		var got scheduler.Memory
		if err != nil || json.Unmarshal(after, &got) != nil || got != want {
			t.Fatal("FSRS", err, want, got)
		}
		memory[attempt.Card] = got
	}
	if retries != len(cards) || second == 0 || session["status"] != "COMPLETED" {
		t.Fatal(retries, second, session)
	}
	f.checkReviews(id, 2*len(cards), len(cards), len(cards))
	calendar, err := scheduler.NewCalendar("UTC")
	if err != nil {
		t.Fatal(err)
	}
	store := persistence.Library{Pool: f.pool, PracticeCalendar: calendar}
	day := memory[cards[0]].LastReview
	summary, err := store.DailyPracticeSummary(t.Context(), practice.DefaultConfig("zh-CN", practice.Daily), day)
	if err != nil || summary.RemainingAllowance != 0 || summary.EligibleNewCards != 0 {
		t.Fatal("Custom introductions did not exhaust the Daily allowance", summary, err)
	}
}

func TestPracticeReviewContentPostgres(t *testing.T) {
	f := newLifecycleFixture(t)
	id, token, prompt := f.startReviews(1, "RECOGNITION")
	path := "/" + id
	revealed := f.call("POST", path+"/reveal", fixtureUUID(), attemptBody(prompt, token, ""), 200)["session"].(map[string]any)
	var entry pgtype.UUID
	if err := f.pool.QueryRow(t.Context(), "SELECT vocabulary_entry_id FROM practice_session_cards WHERE session_id=$1", id).Scan(&entry); err != nil {
		t.Fatal(err)
	}
	f.exec("UPDATE vocabulary_entries SET meaning='changed' WHERE id=$1", entry)
	f.checkConflict(path+"/rate", fixtureUUID(), attemptBody(revealed, token, "GOOD"), "VOCABULARY_CHANGED")
	f.exec("DELETE FROM vocabulary_entries WHERE id=$1", entry)
	f.checkConflict(path+"/rate", fixtureUUID(), attemptBody(revealed, token, "GOOD"), "VOCABULARY_CHANGED")
	f.checkReviews(id, 0, 0, 0)
}

func TestPracticeReviewSchedulerPostgres(t *testing.T) {
	f := newLifecycleFixture(t)
	id, token, prompt := f.startReviews(1, "RECOGNITION")
	path := "/" + id
	revealed := f.call("POST", path+"/reveal", fixtureUUID(), attemptBody(prompt, token, ""), 200)["session"].(map[string]any)
	key, body := fixtureUUID(), attemptBody(revealed, token, "GOOD")
	f.exec(`INSERT INTO practice_cards(vocabulary_entry_id,direction,user_id,language_code,stability,difficulty,
		algorithm,parameter_set,policy,last_review_at,interval_days,due_at)
		SELECT c.vocabulary_entry_id,c.direction,s.user_id,s.language_code,1,2,$2,$3,'unknown',now()+interval '1 hour',
		1,now()+interval '25 hours' FROM practice_session_cards c JOIN practice_sessions s ON s.id=c.session_id
		WHERE s.id=$1`, id, scheduler.Algorithm, scheduler.ParameterSet)
	f.checkConflict(path+"/rate", key, body, "SCHEDULER_STATE_INVALID")
	f.exec(`UPDATE practice_cards SET policy=$2 WHERE vocabulary_entry_id IN
		(SELECT vocabulary_entry_id FROM practice_session_cards WHERE session_id=$1)`, id, scheduler.Policy)
	f.checkConflict(path+"/rate", key, body, "CLOCK_ROLLBACK")
	f.checkReviews(id, 0, 1, 0)
	if read := f.call("GET", path, "", nil, 200); !reflect.DeepEqual(read, revealed) {
		t.Fatal("scheduler failure advanced session", read)
	}
	f.exec(`UPDATE practice_cards SET last_review_at=now()-interval '25 hours',due_at=now()-interval '1 hour'
		WHERE vocabulary_entry_id IN (SELECT vocabulary_entry_id FROM practice_session_cards WHERE session_id=$1)`, id)
	f.call("POST", path+"/rate", key, body, 200)
	f.checkReviews(id, 1, 1, 0)
}

func TestPracticeReviewExpiredCommandsPostgres(t *testing.T) {
	f := newLifecycleFixture(t)
	id, token, _ := f.startReviews(1, "RECOGNITION")
	for _, op := range []string{"pause", "resume", "takeover", "end", "close-results"} {
		path := "/" + id + "/" + op
		key := fixtureUUID()
		state := f.call("GET", "/"+id, "", nil, 200)
		body := commandBody(int(state["version"].(float64)), token)
		code := "VERSION_CONFLICT"
		if op == "takeover" {
			delete(body, "controllerToken")
			body["expectedControllerEpoch"] = state["controllerEpoch"]
			code = "CONTROLLER_CONFLICT"
		}
		result := f.call("POST", path, key, body, 200)
		if op == "takeover" {
			token = result["controllerToken"].(string)
		}
		if replay := f.call("POST", path, key, body, 200); !reflect.DeepEqual(result, replay) {
			t.Fatal(op, replay)
		}
		f.exec("DELETE FROM practice_mutations WHERE key=$1", key)
		f.checkConflict(path, key, body, code)
		read := f.call("GET", "/"+id+"?mutationKey="+key, "", nil, 200)
		outcome := read["reconciliation"].(map[string]any)
		delete(read, "reconciliation")
		if outcome["appliedVersion"] != nil || outcome["originalAttemptId"] != nil || !reflect.DeepEqual(read, result["session"]) {
			t.Fatal(op, outcome, read)
		}
	}
}
