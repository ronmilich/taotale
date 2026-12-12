package practice

import (
	"errors"
	"fmt"
	"slices"
	"testing"
	"time"
)

func TestSelectionOrder(t *testing.T) {
	at := time.Date(2026, 1, 10, 0, 0, 0, 0, time.UTC)
	day := 24 * time.Hour
	newCard := func(id, status string, created time.Time) Candidate {
		return Candidate{Card: Card{id, Recognition}, Status: status, Created: created}
	}
	scheduled := func(id string, due time.Time, r float64) Candidate {
		return Candidate{Card: Card{id, Recognition}, Status: "ACQUIRED", Due: due, Retrievability: r}
	}
	candidates := []Candidate{
		scheduled("risk", at, .7), scheduled("earlier", at.Add(-day), .8), scheduled("tieB", at, .8), scheduled("tieA", at, .8),
		scheduled("future1", at.Add(time.Microsecond), .95), scheduled("future2", at.Add(day), .9),
		newCard("old", "LEARNING", at.Add(-day)), newCard("new", "LEARNING", at), newCard("acquired", "ACQUIRED", at.Add(-2*day)),
	}
	for _, tt := range []struct {
		workflow  string
		remaining int
		want      []string
	}{
		{Daily, 1, []string{"risk", "earlier", "tieA", "tieB", "old"}},
		{Daily, 0, []string{"risk", "earlier", "tieA", "tieB"}},
		{Custom, 0, []string{"risk", "earlier", "tieA", "tieB", "acquired", "old", "new", "future2", "future1"}},
	} {
		cfg := DefaultConfig("ko-KR", tt.workflow)
		cards, err := Select(slices.Clone(candidates), cfg, at, tt.remaining)
		if err != nil {
			t.Fatal(err)
		}
		var ids []string
		for _, c := range cards {
			ids = append(ids, c.EntryID)
		}
		if !slices.Equal(ids, tt.want) {
			t.Fatalf("%s got %v, want %v", tt.workflow, ids, tt.want)
		}
	}
}

func TestPracticeSizes(t *testing.T) {
	cfg := DefaultConfig("ko-KR", Daily)
	if cfg.Size != "30" || cfg.Direction != Recognition {
		t.Fatal(cfg)
	}
	at := time.Now()
	var candidates []Candidate
	for i := range 124 {
		c := Candidate{Card: Card{fmt.Sprint(i), Recognition}, Status: "LEARNING"}
		if i < 24 {
			c.Due = at
		}
		candidates = append(candidates, c)
	}
	cards, err := Select(slices.Clone(candidates), cfg, at, 6)
	if err != nil || len(cards) != 30 {
		t.Fatal(len(cards), err)
	}
	for _, c := range cards[:24] {
		if !slices.ContainsFunc(candidates[:24], func(x Candidate) bool { return x.Card == c }) {
			t.Fatal("new before due", c)
		}
	}
	cfg = DefaultConfig("ko-KR", Custom)
	for size, want := range map[string]int{"10": 10, "30": 30, "50": 50, "100": 100, "ALL": 124} {
		cfg.Size = size
		cards, err := Select(slices.Clone(candidates), cfg, at, 0)
		if err != nil || len(cards) != want {
			t.Fatal(size, len(cards), err)
		}
		cards, err = Select(slices.Clone(candidates[:1]), cfg, at, 0)
		if err != nil || len(cards) != 1 {
			t.Fatal(size, len(cards), err)
		}
	}
	if _, err := Select(nil, cfg, at, 0); !errors.Is(err, ErrNoEligibleCards) {
		t.Fatal(err)
	}
}

func TestMixedSpacingAndMembership(t *testing.T) {
	cfg := DefaultConfig("zh-CN", Custom)
	cfg.Size, cfg.Direction = "ALL", Mixed
	for _, entries := range []int{1, 2, 3, 4, 8, 10000} {
		var pool []Candidate
		for i := range entries {
			for _, d := range []string{Recognition, Recall} {
				pool = append(pool, Candidate{Card: Card{fmt.Sprintf("%05d", i), d}})
			}
		}
		cards, err := Select(pool, cfg, time.Time{}, 0)
		if err != nil || len(cards) != entries*2 {
			t.Fatal(entries, len(cards), err)
		}
		seen := map[Card]bool{}
		last := map[string]int{}
		for i, c := range cards {
			if seen[c] {
				t.Fatal("duplicate", c)
			}
			if prev, ok := last[c.EntryID]; ok && i-prev-1 < min(3, entries-1) {
				t.Fatal("gap", entries, i, prev, c)
			}
			seen[c], last[c.EntryID] = true, i
		}
		slices.Reverse(pool)
		again, err := Select(pool, cfg, time.Time{}, 0)
		if err != nil || !slices.Equal(cards, again) {
			t.Fatal("unstable", entries, err)
		}
	}
}
