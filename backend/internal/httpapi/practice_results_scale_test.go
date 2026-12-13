package httpapi

import (
	"encoding/json"
	"os"
	"slices"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
	"taotale/backend/internal/practice"
	"taotale/backend/internal/practice/scheduler"
)

func TestPracticeResultsScalePostgres(t *testing.T) {
	if os.Getenv("TAOTALE_TEST_PRACTICE_MILLION") != "1" {
		t.Skip("opt in to the 1M-event fixture")
	}
	ctx := t.Context()
	admin, schema := libraryTestDatabase(t)
	fixture := newImportSyncFixture(t, admin, schema)
	store := fixture.store
	calendar, err := scheduler.NewCalendar("UTC")
	if err != nil {
		t.Fatal(err)
	}
	store.PracticeCalendar = calendar
	data, err := os.ReadFile("testdata/practice-results-scale.sql")
	if err != nil {
		t.Fatal(err)
	}
	if _, err := store.Pool.Exec(ctx, string(data), pgx.QueryExecModeSimpleProtocol); err != nil {
		t.Fatal(err)
	}
	var id pgtype.UUID
	if err := store.Pool.QueryRow(ctx, "SELECT id FROM practice_sessions ORDER BY ended_at DESC LIMIT 1").Scan(&id); err != nil {
		t.Fatal(err)
	}
	var cursor, last string
	var times []time.Duration
	count := 0
	for {
		start := time.Now()
		page, err := store.PracticeResults(ctx, id, cursor, 100)
		times = append(times, time.Since(start))
		if err != nil || page.DifficultTotal != 20000 || page.Initial.Hard != 20000 {
			t.Fatal(page.DifficultTotal, err)
		}
		var cards []struct{ VocabularyEntryID, Direction string }
		if err := json.Unmarshal(page.DifficultCards, &cards); err != nil || len(cards) != 100 {
			t.Fatal(len(cards), err)
		}
		for _, card := range cards {
			key := card.VocabularyEntryID + card.Direction
			if key <= last {
				t.Fatal("duplicate or unsorted", key, last)
			}
			last = key
			count++
		}
		if page.NextCursor == nil {
			break
		}
		cursor = *page.NextCursor
	}
	if count != 20000 {
		t.Fatal(count)
	}
	slices.Sort(times)
	t.Logf("200 results pages, service p50 %v, p95 %v", times[99], times[189])
	start := time.Now()
	from := time.Date(2026, 1, 1, 0, 0, 0, 0, time.UTC)
	stats, err := store.PracticeStatistics(ctx, "zh-CN", practice.Mixed, from, from.AddDate(1, 0, 0), from.AddDate(1, 0, 0))
	if err != nil || stats.Attempts != 1000000 || stats.Delayed.Total != 980000 || stats.New.Total != 20000 ||
		len(stats.Cards) != 20000 || len(stats.Days) != 50 || stats.Outcomes.Completed != 50 || stats.Workload.Due != 20000 {
		t.Fatal(err, stats.Attempts, stats.Delayed, len(stats.Cards), stats.Workload)
	}
	t.Log("1M-event statistics", time.Since(start))
}
