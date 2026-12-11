package scheduler

import (
	"encoding/json"
	"errors"
	"math"
	"os"
	"testing"
	"time"

	fsrs "github.com/open-spaced-repetition/go-fsrs/v4"
)

func TestReferenceHistories(t *testing.T) {
	data, err := os.ReadFile("testdata/fsrs6.json")
	if err != nil {
		t.Fatal(err)
	}
	var vectors struct {
		Weights   []float64
		Histories []struct {
			Name    string
			Initial *Memory
			Steps   []struct {
				At, Due                               time.Time
				Rating                                Rating
				Retrievability, Stability, Difficulty float64
				IntervalDays                          int
			}
		}
	}
	if err := json.Unmarshal(data, &vectors); err != nil {
		t.Fatal(err)
	}
	w := fsrs.DefaultWeights()
	if len(vectors.Weights) != len(w) || len(vectors.Histories) == 0 {
		t.Fatal("missing reference data")
	}
	for i, weight := range w {
		if weight != vectors.Weights[i] {
			t.Fatalf("unexpected default coefficient %d", i)
		}
	}
	for _, h := range vectors.Histories {
		t.Run(h.Name, func(t *testing.T) {
			before := h.Initial
			if before != nil {
				before.Algorithm, before.ParameterSet, before.Policy = Algorithm, ParameterSet, Policy
				before.IntervalDays, before.Due = 1, before.LastReview.Add(day)
			}
			for i, want := range h.Steps {
				if before != nil {
					r, err := Retrievability(*before, want.At)
					if err != nil || math.Abs(r-want.Retrievability) > 1e-12 {
						t.Fatalf("step %d recall estimate %.16g, want %.16g: %v", i, r, want.Retrievability, err)
					}
				}
				got, err := Review(before, want.Rating, want.At)
				if err != nil {
					t.Fatal(err)
				}
				if math.Abs(got.Stability-want.Stability) > 2e-5*want.Stability ||
					math.Abs(got.Difficulty-want.Difficulty) > 2e-5*want.Difficulty ||
					got.IntervalDays != want.IntervalDays || !got.Due.Equal(want.Due) || got.LastReview != want.At {
					t.Fatalf("step %d: got %+v, want %+v", i, got, want)
				}
				again, err := Review(before, want.Rating, want.At)
				if err != nil || got != again {
					t.Fatal("non-deterministic review", err)
				}
				raw, err := json.Marshal(got)
				if err != nil {
					t.Fatal(err)
				}
				var restored Memory
				if err := json.Unmarshal(raw, &restored); err != nil || restored != got {
					t.Fatal("checkpoint did not round-trip", err)
				}
				before = &restored
			}
		})
	}
}

func TestInvalidInput(t *testing.T) {
	at := time.Date(2026, 4, 9, 1, 2, 3, 123456000, time.UTC)
	m, err := Review(nil, Good, at)
	if err != nil {
		t.Fatal(err)
	}
	for _, change := range []func(*Memory){
		func(m *Memory) { m.Difficulty = math.NaN() }, func(m *Memory) { m.Stability = math.Inf(1) },
		func(m *Memory) { m.Stability = 0 }, func(m *Memory) { m.Stability = 36501 },
		func(m *Memory) { m.Difficulty = 11 }, func(m *Memory) { m.ParameterSet = "" },
		func(m *Memory) { m.Policy = "future" }, func(m *Memory) { m.Algorithm = "FSRS-5" },
		func(m *Memory) { m.IntervalDays = 0 }, func(m *Memory) { m.IntervalDays = 36501 },
		func(m *Memory) { m.Due = at }, func(m *Memory) { m.LastReview = time.Time{} },
	} {
		bad := m
		change(&bad)
		if _, err := Review(&bad, Good, at); !errors.Is(err, ErrInvalidMemory) {
			t.Fatal(bad, err)
		}
		if _, err := Retrievability(bad, at); !errors.Is(err, ErrInvalidMemory) {
			t.Fatal(bad, err)
		}
	}
	for _, grade := range []Rating{-1, 0, 5, 257} {
		if _, err := Review(nil, grade, at); err == nil {
			t.Fatal(grade)
		}
	}
	for _, instant := range []time.Time{{}, time.Date(9999, 12, 31, 0, 0, 0, 0, time.UTC)} {
		if _, err := Review(nil, Easy, instant); err == nil {
			t.Fatal(instant)
		}
	}
	if _, err := Review(&m, Good, at.Add(-time.Nanosecond)); !errors.Is(err, ErrClockRollback) {
		t.Fatal(err)
	}
	if _, err := Retrievability(m, at.Add(-time.Nanosecond)); !errors.Is(err, ErrClockRollback) {
		t.Fatal(err)
	}
	if got, err := elapsedDays(m, at.AddDate(400, 0, 0)); err != nil || got != 146097 {
		t.Fatal(got, err)
	}
}

func TestV1Checkpoint(t *testing.T) {
	// A persisted v1 example keeps JSON names and version identifiers under test.
	const checkpoint = `{"algorithm":"FSRS-6","parameterSet":"fsrs-6-published-defaults-21-v1",
	"policy":"taotale-fsrs6-v1","stability":8.2956,"difficulty":1,"intervalDays":8,
	"lastReview":"2026-01-01T12:00:00.123456Z","due":"2026-01-09T12:00:00.123456Z"}`
	var restored Memory
	if err := json.Unmarshal([]byte(checkpoint), &restored); err != nil {
		t.Fatal(err)
	}
	at := time.Date(2026, 1, 1, 21, 0, 0, 123456789, time.FixedZone("UTC+9", 9*3600))
	fresh, err := Review(nil, Easy, at)
	if err != nil || fresh != restored {
		t.Fatalf("first Easy checkpoint: %+v, %v", fresh, err)
	}
}

func TestLocalDaysAndElapsedTime(t *testing.T) {
	ny, err := NewCalendar("America/New_York")
	if err != nil {
		t.Fatal(err)
	}
	utc, err := NewCalendar("UTC")
	if err != nil {
		t.Fatal(err)
	}
	for _, zone := range []string{"", "Local", "localtime", "Missing/Zone"} {
		if _, err := NewCalendar(zone); err == nil {
			t.Fatal(zone)
		}
	}
	// Each pair is consecutive local midnights. Elapsed model days are
	// independent of both the introduction date and the session timezone.
	for _, tc := range []struct {
		start          time.Time
		hours, elapsed int
	}{
		{time.Date(2026, 3, 8, 5, 0, 0, 0, time.UTC), 23, 0},
		{time.Date(2026, 11, 1, 4, 0, 0, 0, time.UTC), 25, 1},
	} {
		now := tc.start
		clock := func() time.Time { return now }
		first, err := ny.DayAt(clock())
		if err != nil {
			t.Fatal(err)
		}
		m, err := Review(nil, Again, clock())
		if err != nil {
			t.Fatal(err)
		}
		now = now.Add(time.Duration(tc.hours)*time.Hour - time.Microsecond)
		still, err := ny.DayAt(clock())
		if err != nil || still != first {
			t.Fatal(still, first, err)
		}
		other, err := utc.DayAt(clock())
		if err != nil || other.Date == first.Date || first.Zone != "America/New_York" || other.Zone != "UTC" {
			t.Fatal(other, first, err)
		}
		now = now.Add(time.Microsecond)
		next, err := ny.DayAt(clock())
		if err != nil || next.Date == first.Date {
			t.Fatal(next, first, err)
		}
		if days, err := elapsedDays(m, clock()); err != nil || days != uint64(tc.elapsed) {
			t.Fatal(days, err)
		}
		if !m.Due.Equal(tc.start.Add(24 * time.Hour)) {
			t.Fatal(m.Due)
		}
	}
}
