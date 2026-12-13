package httpapi

import (
	"reflect"
	"testing"
	"time"

	"taotale/backend/internal/persistence"
	"taotale/backend/internal/practice"
	"taotale/backend/internal/practice/scheduler"
)

func (f *lifecycleFixture) assess(path, token string, session map[string]any, rating string) map[string]any {
	f.t.Helper()
	revealed := f.call("POST", path+"/reveal", fixtureUUID(), attemptBody(session, token, ""), 200)["session"].(map[string]any)
	return f.call("POST", path+"/rate", fixtureUUID(), attemptBody(revealed, token, rating), 200)["session"].(map[string]any)
}

func TestPracticeResultsPostgres(t *testing.T) {
	f := newLifecycleFixture(t)
	id, token, session := f.startReviews(5, "MIXED")
	path := "/" + id
	results := path + "/results"
	f.call("GET", results, "", nil, 409)
	f.call("GET", "/"+fixtureUUID()+"/results", "", nil, 404)
	for _, query := range []string{"?limit=0", "?limit=101", "?limit=x", "?limit=3&limit=4", "?cursor=", "?cursor=bad"} {
		f.call("GET", results+query, "", nil, 400)
	}
	initial := []string{"AGAIN", "AGAIN", "AGAIN", "HARD", "HARD", "HARD", "HARD", "HARD", "GOOD", "EASY"}
	retries := []string{"AGAIN", "GOOD", "HARD", "AGAIN"}
	i, x := 0, 0
	for session["status"] == "ACTIVE" {
		var rating string
		if session["currentAttempt"].(map[string]any)["kind"] == "INITIAL" {
			rating = initial[i]
			i++
		} else {
			rating = retries[x]
			x++
		}
		session = f.assess(path, token, session, rating)
	}
	if i != 10 || x != 4 {
		t.Fatal(i, x)
	}
	first := f.call("GET", results, "", nil, 200)
	if first["firstSuccesses"] != 7. || first["firstFailures"] != 3. || first["recovered"] != 2. || first["finalSuccesses"] != 9. ||
		first["totalRatedAttempts"] != 14. || first["untestedInitial"] != 0. || first["difficultTotal"] != 8. || first["undoAttemptId"] != session["undoAttemptId"] ||
		!reflect.DeepEqual(first["initialRatings"], map[string]any{"again": 3., "hard": 5., "good": 1., "easy": 1.}) {
		t.Fatal(first)
	}
	cards := first["difficultCards"].([]any)
	cursor := first["nextCursor"].(string)
	next := f.call("GET", results+"?limit=100&cursor="+cursor, "", nil, 200)
	if len(cards) != 5 || next["nextCursor"] != nil || next["difficultTotal"] != 8. {
		t.Fatal(first, next)
	}
	cards = append(cards, next["difficultCards"].([]any)...)
	if len(cards) != 8 {
		t.Fatal(cards)
	}
	identities := map[string]bool{}
	var last string
	for i, v := range cards {
		card := v.(map[string]any)
		key := card["vocabularyEntryId"].(string) + card["direction"].(string)
		if identities[key] || card["reading"] != "reading" {
			t.Fatal(card)
		}
		identities[key] = true
		switch i {
		case 0:
			if card["outcome"] != "UNRESOLVED" || card["againCount"] != 3. {
				t.Fatal(card)
			}
		case 1, 2:
			if card["outcome"] != "RECOVERED" || card["hardCount"] != float64(2-i) {
				t.Fatal(card)
			}
		default:
			if card["outcome"] != "INITIAL_HARD" || key <= last {
				t.Fatal(card, last)
			}
			last = key
		}
	}
	// Correct the final second retry. A stale page must never be mixed with new counts.
	restored := f.call("POST", path+"/undo", fixtureUUID(), undoBody(session, token), 200)["session"].(map[string]any)
	if response := f.call("GET", results+"?cursor="+cursor, "", nil, 409); response["error"].(map[string]any)["code"] != "VERSION_CONFLICT" {
		t.Fatal(response)
	}
	f.call("POST", path+"/rate", fixtureUUID(), attemptBody(restored, token, "EASY"), 200)
	corrected := f.call("GET", results+"?limit=100", "", nil, 200)
	if corrected["recovered"] != 3. || corrected["finalSuccesses"] != 10. || corrected["totalRatedAttempts"] != 14. || corrected["firstFailures"] != 3. {
		t.Fatal(corrected)
	}
	top := corrected["difficultCards"].([]any)[0].(map[string]any)
	if top["outcome"] != "RECOVERED" || top["againCount"] != 2. {
		t.Fatal(top)
	}
	entry, _ := parseID(top["vocabularyEntryId"].(string))
	store := persistence.Library{Pool: f.pool}
	if err := store.DeleteVocabulary(t.Context(), entry); err != nil {
		t.Fatal(err)
	}
	after := f.call("GET", results+"?limit=100", "", nil, 200)
	if after["undoAttemptId"] != nil || !reflect.DeepEqual(after["difficultCards"], corrected["difficultCards"]) {
		t.Fatal(after)
	}
}

func TestPracticeResultsPartialPostgres(t *testing.T) {
	f := newLifecycleFixture(t)
	store := persistence.Library{Pool: f.pool}
	for _, rated := range []int{0, 1} {
		id, token, state := f.startReviews(3, "RECOGNITION")
		path := "/" + id
		if rated == 1 {
			state = f.assess(path, token, state, "AGAIN")
		}
		if err := store.DeleteVocabulary(t.Context(), f.selectedEntry(id, 2)); err != nil {
			t.Fatal(err)
		}
		f.call("POST", path+"/end", fixtureUUID(), commandBody(int(state["version"].(float64))+1, token), 200)
		result := f.call("GET", path+"/results", "", nil, 200)
		session := result["session"].(map[string]any)
		progress := session["progress"].(map[string]any)
		if session["status"] != "ENDED_EARLY" || progress["initialSize"] != 3. || progress["excludedInitial"] != 1. ||
			progress["ratedInitial"] != float64(rated) || result["untestedInitial"] != float64(2-rated) ||
			result["firstFailures"] != float64(rated) || result["difficultTotal"] != float64(rated) || result["nextCursor"] != nil ||
			len(result["difficultCards"].([]any)) != rated {
			t.Fatal(result)
		}
	}
}

func TestPracticeStatisticsPostgres(t *testing.T) {
	admin, schema := libraryTestDatabase(t)
	isolated := newImportSyncFixture(t, admin, schema)
	store := isolated.store
	calendar, err := scheduler.NewCalendar("UTC")
	if err != nil {
		t.Fatal(err)
	}
	store.PracticeCalendar = calendar
	f := &lifecycleFixture{t, store.Pool, lifecycleRouter(t, store.Pool), isolated.route.Spec}
	id, token, state := f.startReviews(3, "MIXED")
	path := "/" + id
	start := time.Date(2026, 4, 1, 0, 0, 0, 0, time.UTC)
	end := start.Add(24 * time.Hour)
	// The fixture gives each selected direction its own pre-review context.
	// Exactly 24h and due equality qualify. One microsecond on either side
	// exercises both independent boundaries, including overlapping cohorts.
	f.exec(`WITH inputs AS (
		SELECT c.*,row_number() OVER (ORDER BY direction DESC,initial_ordinal) AS n
		FROM practice_session_cards c WHERE session_id=$1
	), events AS (
		SELECT i.*, $2::timestamptz + (n-1)*interval '1 hour' AS at,
			CASE n WHEN 1 THEN 'HARD' WHEN 2 THEN 'AGAIN' WHEN 3 THEN 'GOOD'
				WHEN 4 THEN 'EASY' WHEN 5 THEN 'AGAIN' ELSE 'HARD' END AS rating FROM inputs i
	)
	INSERT INTO review_events(attempt_id,session_id,session_card_id,user_id,language_code,sequence,kind,
		reviewed_at,local_day,timezone_name,previous_review_at,previous_due_at,word,meaning,reading,content_revision,
		original_rating,original_mutation_key,effective_rating,before_memory,after_memory)
	SELECT gen_random_uuid(),e.session_id,e.id,u.id,'zh-CN',n,'INITIAL',at,($2 AT TIME ZONE 'UTC')::date,'UTC',
		CASE WHEN n=6 THEN NULL WHEN n IN(3,5) THEN at-interval '24 hours'+interval '1 microsecond' ELSE at-interval '24 hours' END,
		CASE WHEN n=6 THEN NULL WHEN n IN(4,5) THEN at+interval '1 microsecond' ELSE at END,
		word,meaning,reading,content_revision,rating,gen_random_uuid(),rating,CASE WHEN n<>6 THEN '{}'::jsonb END,'{}'
	FROM events e CROSS JOIN users u WHERE u.singleton`, id, start)
	f.exec(`INSERT INTO review_events(attempt_id,session_id,session_card_id,user_id,language_code,sequence,kind,
		reviewed_at,local_day,timezone_name,previous_review_at,previous_due_at,word,meaning,content_revision,
		original_rating,original_mutation_key,effective_rating,before_memory,after_memory)
		SELECT gen_random_uuid(),session_id,session_card_id,user_id,language_code,7,'RETRY_1',
		reviewed_at+interval '1 minute',local_day,timezone_name,reviewed_at,reviewed_at+interval '24 hours',
		word,meaning,content_revision,'GOOD',gen_random_uuid(),'GOOD','{}','{}'
		FROM review_events WHERE session_id=$1 AND sequence=2`, id)
	stats := func(lang, dir string, from, until time.Time) persistence.PracticeStatistics {
		t.Helper()
		s, err := store.PracticeStatistics(t.Context(), lang, dir, from, until, start)
		if err != nil {
			t.Fatal(err)
		}
		return s
	}
	all := stats("zh-CN", practice.Mixed, start, end)
	if all.Delayed != (practice.Sample{Count: 1, Total: 2}) || all.Early != (practice.Sample{Count: 1, Total: 2}) ||
		all.Short != (practice.Sample{Count: 1, Total: 2}) || all.New != (practice.Sample{Count: 1, Total: 1}) ||
		all.Attempts != 7 || all.Recovered != 1 || all.Initial.Again != 2 || all.Recall().FinalSuccess.Count != 5 ||
		len(all.Cards) != 6 || len(all.Days) != 1 || all.Days[0].Introductions != 1 || all.Days[0].Failures != 2 ||
		all.Workload.RemainingAllowance != 9 || all.Workload.Usable != 6 || all.Outcomes.Completed != 0 {
		t.Fatal(all)
	}
	recognition := stats("zh-CN", practice.Recognition, start, end)
	recall := stats("zh-CN", practice.Recall, start, end)
	if recognition.Delayed != all.Delayed || recall.Delayed.Percent() != nil || recognition.Attempts != 4 || recall.Attempts != 3 ||
		stats("ko-KR", practice.Mixed, start, end).Attempts != 0 || stats("zh-CN", practice.Mixed, start, start.Add(time.Hour)).Attempts != 1 {
		t.Fatal(recognition, recall)
	}
	f.call("POST", path+"/end", fixtureUUID(), commandBody(int(state["version"].(float64)), token), 200)
	if err := store.DeleteVocabulary(t.Context(), f.selectedEntry(id, 0)); err != nil {
		t.Fatal(err)
	}
	after := stats("zh-CN", practice.Mixed, start, end)
	if after.Assessments != all.Assessments || after.Workload.Usable != 4 || after.Delayed != all.Delayed || len(after.Cards) != 6 {
		t.Fatal(after)
	}
}

func TestPracticeStatisticsCorrectionsPostgres(t *testing.T) {
	ctx := t.Context()
	admin, schema := libraryTestDatabase(t)
	isolated := newImportSyncFixture(t, admin, schema)
	store := isolated.store
	calendar, err := scheduler.NewCalendar("UTC")
	if err != nil {
		t.Fatal(err)
	}
	store.PracticeCalendar = calendar
	f := &lifecycleFixture{t, store.Pool, lifecycleRouter(t, store.Pool), isolated.route.Spec}
	from := time.Now().UTC().Add(-time.Hour)
	stats := func(now time.Time) persistence.PracticeStatistics {
		t.Helper()
		s, err := store.PracticeStatistics(ctx, "zh-CN", practice.Mixed, from, from.Add(2*time.Hour), now)
		if err != nil {
			t.Fatal(err)
		}
		return s
	}
	id, token, rated := f.revealAndRate(1, "AGAIN")
	path := "/" + id
	at := time.Now().UTC()
	s := stats(at)
	if s.Outcomes.Completed != 1 || s.Attempts != 1 || s.New != (practice.Sample{Count: 0, Total: 1}) ||
		s.Workload.Usable != 2 || s.Workload.NeverRated != 1 || s.Workload.Future != 1 || s.Workload.EligibleNew != 1 {
		t.Fatal(s)
	}
	restored := f.call("POST", path+"/undo", fixtureUUID(), undoBody(rated, token), 200)["session"].(map[string]any)
	s = stats(at)
	if s.Attempts != 0 || len(s.Days) != 0 || len(s.Cards) != 0 || s.New.Percent() != nil || s.Recall().Recovery.Percent() != nil ||
		s.Outcomes.Completed != 0 || s.Workload.NeverRated != 2 || s.Workload.Practiced != 0 || s.Workload.RemainingAllowance != 10 {
		t.Fatal(s)
	}
	f.call("POST", path+"/rate", fixtureUUID(), attemptBody(restored, token, "HARD"), 200)
	var due time.Time
	if err := f.pool.QueryRow(ctx, "SELECT due_at FROM practice_cards").Scan(&due); err != nil {
		t.Fatal(err)
	}
	s = stats(due)
	if s.Initial.Again != 0 || s.Initial.Hard != 1 || s.New != (practice.Sample{Count: 1, Total: 1}) ||
		s.Workload.Due != 1 || s.Workload.Overdue != 0 || s.Workload.Future != 0 ||
		stats(due.Add(time.Microsecond)).Workload.Overdue != 1 || stats(due.Add(-time.Microsecond)).Workload.Future != 1 {
		t.Fatal(s)
	}
	partial, other, prompt := f.startReviews(3, "ACTIVE_RECALL")
	for range 3 {
		prompt = f.assess("/"+partial, other, prompt, "AGAIN")
	}
	f.call("POST", "/"+partial+"/end", fixtureUUID(), commandBody(int(prompt["version"].(float64)), other), 200)
	empty, controller, _ := f.startReviews(1, "RECOGNITION")
	f.call("POST", "/"+empty+"/end", fixtureUUID(), commandBody(1, controller), 200)
	s = stats(at)
	if s.Outcomes.EndedEarly != 2 || s.Outcomes.Completed != 1 || s.New != (practice.Sample{Count: 1, Total: 4}) ||
		*s.Recall().FirstSuccess.Percent() != 25 || len(s.Cards) != 4 || s.Workload.Practiced != 4 {
		t.Fatal(s)
	}
}
