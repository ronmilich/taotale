package httpapi

import (
	"context"
	"encoding/json"
	"errors"
	"log/slog"
	"net/http/httptest"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/getkin/kin-openapi/openapi3"
	"github.com/getkin/kin-openapi/routers"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
	"taotale/backend/internal/persistence"
	"taotale/backend/internal/practice"
	"taotale/backend/internal/practice/scheduler"
	"taotale/backend/internal/tts"
)

func TestPracticeSelectionScalePostgres(t *testing.T) {
	ctx := t.Context()
	pool, _ := libraryTestDatabase(t)
	tx, err := pool.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer tx.Rollback(context.Background())
	fixture, err := os.ReadFile("testdata/practice-selection-scale.sql")
	if err != nil {
		t.Fatal(err)
	}
	if _, err := tx.Exec(ctx, string(fixture), pgx.QueryExecModeSimpleProtocol); err != nil {
		t.Fatal(err)
	}
	calendar, err := scheduler.NewCalendar("America/New_York")
	if err != nil {
		t.Fatal(err)
	}
	store := persistence.Library{Pool: pool, PracticeCalendar: calendar}
	cfg := practice.DefaultConfig("zh-CN", practice.Custom)
	cfg.Direction, cfg.Size, cfg.Status = practice.Mixed, "ALL", "ALL"
	var item pgtype.UUID
	if err := tx.QueryRow(ctx, "SELECT id FROM scale_item").Scan(&item); err != nil {
		t.Fatal(err)
	}
	cfg.Items = []pgtype.UUID{item}
	at := time.Date(2026, 11, 2, 4, 15, 0, 0, time.UTC)
	all, err := store.SelectInitial(ctx, tx, cfg, at)
	if err != nil || len(all) != 20000 {
		t.Fatalf("Custom All: %d cards, %v", len(all), err)
	}
	seen := make(map[practice.Card]bool, len(all))
	for _, card := range all {
		if seen[card] {
			t.Fatal("duplicate Custom card", card)
		}
		seen[card] = true
	}
	daily := practice.DefaultConfig("zh-CN", practice.Daily)
	daily.Direction, daily.Size = practice.Mixed, "ALL"
	for _, tc := range []struct {
		at   time.Time
		want int
	}{
		{at.Add(-time.Microsecond), 0}, {at, 20},
	} {
		cards, err := store.SelectInitial(ctx, tx, daily, tc.at)
		if err != nil && !errors.Is(err, practice.ErrNoEligibleCards) {
			t.Fatal(err)
		}
		var ids []string
		for _, card := range cards {
			ids = append(ids, card.EntryID)
		}
		var due, newCount int
		err = tx.QueryRow(ctx, `SELECT count(*) FILTER (WHERE w.n<=10),count(*) FILTER (WHERE w.n>10)
			FROM unnest($1::text[]) selected(id) JOIN scale_words w ON w.id::text=selected.id`, ids).Scan(&due, &newCount)
		if err != nil || due != tc.want || newCount != 0 {
			t.Fatalf("Daily at %s: %d fixture due, %d new, %v", tc.at, due, newCount, err)
		}
	}
}

func TestPracticeSelectionPostgres(t *testing.T) {
	ctx := t.Context()
	pool, _ := libraryTestDatabase(t)
	conn, err := pool.Acquire(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer conn.Release()
	calendar, err := scheduler.NewCalendar("America/New_York")
	if err != nil {
		t.Fatal(err)
	}
	store := &persistence.Library{Pool: pool, PracticeCalendar: calendar}
	daily := practice.DefaultConfig("zh-CN", practice.Daily)
	daily.Direction = practice.Mixed
	summary := func(config practice.Config, instant string) persistence.PracticeSummary {
		t.Helper()
		at, err := time.Parse(time.RFC3339Nano, instant)
		if err != nil {
			t.Fatal(err)
		}
		s, err := store.DailyPracticeSummary(ctx, config, at)
		if err != nil {
			t.Fatal(err)
		}
		return s
	}
	const beforeDue = "2026-11-02T05:29:59.999999Z"
	const due = "2026-11-02T05:30:00Z"
	before := summary(daily, due)
	fixture, err := os.ReadFile("testdata/practice-selection.sql")
	if err != nil {
		t.Fatal(err)
	}
	if _, err = conn.Exec(ctx, string(fixture), pgx.QueryExecModeSimpleProtocol); err != nil {
		t.Fatal(err)
	}
	defer func() {
		_, err := conn.Exec(context.Background(), `
          DELETE FROM review_events WHERE session_id IN (SELECT id FROM selection_session);
          DELETE FROM practice_session_cards WHERE session_id IN (SELECT id FROM selection_session);
          DELETE FROM practice_sessions WHERE id IN (SELECT id FROM selection_session);
          DELETE FROM library_items WHERE id IN (SELECT id FROM selection_items);
          DELETE FROM vocabulary_entries WHERE id IN (SELECT id FROM selection_words);
          DROP TABLE selection_session, selection_cards, selection_words, selection_items;`, pgx.QueryExecModeSimpleProtocol)
		if err != nil {
			t.Error(err)
		}
	}()
	got := summary(daily, due)
	if got.UsableEntries-before.UsableEntries != 5 || got.DueCards-before.DueCards != 1 ||
		got.DueCards-summary(daily, beforeDue).DueCards != 1 {
		t.Fatal("due boundary or unusable vocabulary", got, before)
	}
	for _, tt := range []struct {
		at   string
		want int
	}{
		{"2026-11-01T06:45:00Z", 8}, {"2026-11-02T04:59:59Z", 8}, {"2026-11-02T05:00:00Z", 10},
	} {
		if s := summary(daily, tt.at); s.RemainingAllowance != tt.want {
			t.Fatal(tt, s)
		}
	}
	ko := daily
	ko.Language = "ko-KR"
	if s := summary(ko, "2026-11-02T04:59:59Z"); s.RemainingAllowance != 10 || s.Unfinished == nil || s.Unfinished.LanguageCode != "zh-CN" {
		t.Fatal(s)
	}

	var topics, items []pgtype.UUID
	if err := conn.QueryRow(ctx, "SELECT array_agg(id) FROM topics WHERE system_key IN ('history','science')").Scan(&topics); err != nil {
		t.Fatal(err)
	}
	if err := conn.QueryRow(ctx, "SELECT array_agg(id) FROM selection_items").Scan(&items); err != nil {
		t.Fatal(err)
	}
	api := Router(HealthChecks{}, slog.New(slog.DiscardHandler), "", nil, nil, tts.Mock{}, store)
	spec, err := openapi3.NewLoader().LoadFromFile("../../api/openapi.yaml")
	if err != nil {
		t.Fatal(err)
	}
	call := func(method, route, path string, body any, status int) map[string]any {
		t.Helper()
		data, err := json.Marshal(body)
		if err != nil {
			t.Fatal(err)
		}
		req := httptest.NewRequest(method, "http://localhost/api/v1/practice"+path, strings.NewReader(string(data)))
		req.Header.Set("Content-Type", "application/json")
		rec := httptest.NewRecorder()
		api.ServeHTTP(rec, req)
		item := spec.Paths.Find("/practice" + route)
		requireContractResponse(t, req, &routers.Route{Spec: spec, Path: "/practice" + route, PathItem: item, Operation: item.GetOperation(method)}, rec, status)
		var result map[string]any
		if err := json.Unmarshal(rec.Body.Bytes(), &result); err != nil {
			t.Fatal(err)
		}
		return result
	}
	res := call("GET", "/summary", "/summary?languageCode=ko-KR&direction=ACTIVE_RECALL", nil, 200)
	unfinished := res["unfinishedSession"].(map[string]any)
	progress := unfinished["progress"].(map[string]any)
	if unfinished["status"] != "PAUSED" || progress["ratedInitial"] != 2. || progress["ratedRetries"] != 1. || progress["pendingRetries"] != 1. {
		t.Fatal(res)
	}
	filters := map[string]any{"topicIds": topics, "libraryItemIds": items}
	input := map[string]any{"workflow": "CUSTOM", "languageCode": "zh-CN", "direction": "MIXED", "size": "ALL", "filters": filters}
	preview := func(entries, cards int) {
		t.Helper()
		got := call("POST", "/preview", "/preview", input, 200)
		if got["matchingEntries"] != float64(entries) || got["eligibleCards"] != float64(cards) || got["plannedInitialSize"] != float64(cards) {
			t.Fatal(input, got)
		}
	}
	preview(2, 4)
	filters["status"] = "ALL"
	preview(2, 4)
	delete(filters, "topicIds")
	preview(3, 6)
	filters["minimumPreviousFailures"] = 1
	preview(2, 2)
	input["direction"] = "RECOGNITION"
	preview(1, 1)
	input["direction"] = "ACTIVE_RECALL"
	preview(1, 1)
	filters["minimumPreviousFailures"] = 2
	preview(0, 0)
	filters["minimumPreviousFailures"] = 0
	call("POST", "/preview", "/preview", input, 400)
	for _, invalid := range []any{nil, map[string]any{"minimumPreviousFailures": nil}, map[string]any{"topicIds": []string{"bad"}}, map[string]any{"extra": true}} {
		input["filters"] = invalid
		call("POST", "/preview", "/preview", input, 400)
	}

	cfg := practice.DefaultConfig("zh-CN", practice.Custom)
	cfg.Topics, cfg.Items, cfg.Direction = topics, items, practice.Mixed
	// Preview saw two entries. Change one meaning before selection starts.
	_, err = conn.Exec(ctx, "UPDATE vocabulary_entries SET meaning=NULL WHERE id=(SELECT id FROM selection_words WHERE n=2)")
	if err != nil {
		t.Fatal(err)
	}
	selectCards := func(cfg practice.Config) (cards []practice.Card, err error) {
		at, _ := time.Parse(time.RFC3339, due)
		err = pgx.BeginTxFunc(ctx, pool, pgx.TxOptions{AccessMode: pgx.ReadOnly, IsoLevel: pgx.RepeatableRead}, func(tx pgx.Tx) error {
			var err error
			cards, err = store.SelectInitial(ctx, tx, cfg, at)
			return err
		})
		return
	}
	cards, err := selectCards(cfg)
	if err != nil || len(cards) != 2 || cards[0].Direction != practice.Recognition || cards[0].EntryID != cards[1].EntryID {
		t.Fatal(cards, err)
	}
	cfg.Status = "ACQUIRED"
	if _, err = selectCards(cfg); !errors.Is(err, practice.ErrNoEligibleCards) {
		t.Fatal(err)
	}
	if _, err = selectCards(daily); err != nil {
		t.Fatal(err)
	}
	if s := summary(daily, "2026-11-02T04:59:59Z"); s.RemainingAllowance != 8 {
		t.Fatal("selection consumed introductions", s)
	}
}
