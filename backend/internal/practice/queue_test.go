package practice

import (
	"encoding/json"
	"errors"
	"fmt"
	"math/rand"
	"reflect"
	"testing"

	"github.com/jackc/pgx/v5/pgtype"
	"taotale/backend/internal/practice/scheduler"
)

var testSession = pgtype.UUID{Bytes: [16]byte{1}, Valid: true}

func newTestQueue(t *testing.T, names ...string) *Queue {
	t.Helper()
	cards := make([]Card, len(names))
	seen := map[string]bool{}
	for i, name := range names {
		direction := Recognition
		if seen[name] {
			direction = Recall
		}
		seen[name] = true
		cards[i] = Card{name, direction}
	}
	q, err := NewQueue(testSession, cards)
	if err != nil {
		t.Fatal(err)
	}
	return q
}

func rateNext(t *testing.T, q *Queue, i int, kind AttemptKind, rating scheduler.Rating) {
	t.Helper()
	a, ok := q.Current()
	if !ok || a.Ordinal != i || a.Kind != kind {
		t.Fatalf("want ordinal %d %s, got %+v, available %t", i, kind, a, ok)
	}
	if err := q.Rate(a.ID, rating); err != nil {
		t.Fatal(err)
	}
}

func TestQueueRetryPriority(t *testing.T) {
	q := newTestQueue(t, "A", "B", "C", "D", "E", "F", "G", "H")
	rateNext(t, q, 0, Initial, scheduler.Again)
	rateNext(t, q, 1, Initial, scheduler.Hard)
	rateNext(t, q, 2, Initial, scheduler.Good)
	rateNext(t, q, 3, Initial, scheduler.Easy)
	rateNext(t, q, 0, Retry1, scheduler.Again)
	rateNext(t, q, 4, Initial, scheduler.Easy)
	rateNext(t, q, 5, Initial, scheduler.Hard)
	rateNext(t, q, 6, Initial, scheduler.Again)
	rateNext(t, q, 7, Initial, scheduler.Good)
	// G has one intervening rating. A's second retry has four.
	rateNext(t, q, 6, Retry1, scheduler.Good)
	rateNext(t, q, 0, Retry2, scheduler.Again)
	if q.Status() != QueueCompleted || q.Progress() != (QueueProgress{InitialSize: 8, RatedInitial: 8, RatedRetries: 3}) {
		t.Fatal(q.Progress())
	}
	if state, _ := q.CardRetryState(0); state != RetryExhausted {
		t.Fatal(state)
	}
	if state, _ := q.CardRetryState(6); state != NoRetry {
		t.Fatal(state)
	}
	row := q.Snapshot().Cards[0]
	if row.Initial.Rating != scheduler.Again || row.Retry2.Rating != scheduler.Again {
		t.Fatal(row)
	}
}

func TestQueueOppositeExposure(t *testing.T) {
	q := newTestQueue(t, "A", "B", "C", "A", "D", "E", "F", "G")
	rateNext(t, q, 0, Initial, scheduler.Again)
	for _, i := range []int{1, 2, 3, 4, 5, 6} {
		rateNext(t, q, i, Initial, scheduler.Good)
	}
	rateNext(t, q, 0, Retry1, scheduler.Hard)
	rateNext(t, q, 7, Initial, scheduler.Good)
	if q.Status() != QueueCompleted {
		t.Fatal(q.Progress())
	}
}

func TestQueueImpossibleSpacing(t *testing.T) {
	for _, names := range [][]string{{"A"}, {"A", "A"}} {
		q := newTestQueue(t, names...)
		for i := range names {
			rateNext(t, q, i, Initial, scheduler.Again)
		}
		if q.Status() != QueueCompleted || q.Progress() != (QueueProgress{InitialSize: len(names), RatedInitial: len(names)}) {
			t.Fatal(q.Progress())
		}
		for i, row := range q.Snapshot().Cards {
			if state, _ := q.CardRetryState(i); state != RetryDeferred {
				t.Fatal(state)
			}
			if row.Initial.Rating != scheduler.Again || row.Retry1 != (Assessment{}) || row.Excluded != "" {
				t.Fatal(row)
			}
		}
	}
}

func TestQueueExclusions(t *testing.T) {
	q := newTestQueue(t, "A", "B", "C", "D", "E", "F")
	rateNext(t, q, 0, Initial, scheduler.Again)
	for i := 1; i <= 3; i++ {
		rateNext(t, q, i, Initial, scheduler.Good)
	}
	rateNext(t, q, 0, Retry1, scheduler.Again)
	if state, _ := q.CardRetryState(0); state != RetryPending {
		t.Fatal(state)
	}
	q.ExcludeEntry("E")
	q.ExcludeEntry("A") // Its second retry was already deferred by the loss of initial coverage.
	if state, _ := q.CardRetryState(0); state != RetryDeferred {
		t.Fatal(state)
	}
	rateNext(t, q, 5, Initial, scheduler.Hard)
	if q.Status() != QueueEndedEarly || q.Progress() != (QueueProgress{InitialSize: 6, RatedInitial: 5, RatedRetries: 1, ExcludedInitial: 1}) {
		t.Fatal(q.Progress())
	}

	q = newTestQueue(t, "A", "B", "A")
	rateNext(t, q, 0, Initial, scheduler.Again)
	b, _ := q.Current()
	q.ExcludeEntry("A")
	q.ExcludeEntry("A")
	if state, _ := q.CardRetryState(0); state != RetryExcluded {
		t.Fatal(state)
	}
	if p := q.Progress(); p != (QueueProgress{InitialSize: 3, RatedInitial: 1, ExcludedInitial: 1, ExcludedRetries: 1}) {
		t.Fatal(p)
	}
	if current, _ := q.Current(); current != b {
		t.Fatal("unrelated exclusion replaced the prompt")
	}
	q.ExcludeEntry("B")
	if q.Status() != QueueEndedEarly || q.Progress().RatedInitial != 1 {
		t.Fatal(q.Progress())
	}
	if err := q.Rate(b.ID, scheduler.Again); !errors.Is(err, ErrWrongAttempt) {
		t.Fatal(err)
	}

	q = newTestQueue(t, "A")
	q.ExcludeEntry("A")
	if q.Status() != QueueEndedEarly || q.Progress() != (QueueProgress{InitialSize: 1, ExcludedInitial: 1}) {
		t.Fatal(q.Progress())
	}
}

func TestQueueIdentityAndValidation(t *testing.T) {
	for _, cards := range [][]Card{nil, {{"", Recognition}}, {{"A", Mixed}}, {{"A", Recognition}, {"A", Recognition}}} {
		if _, err := NewQueue(testSession, cards); err == nil {
			t.Fatal(cards)
		}
	}
	cards := []Card{{"A", Recognition}, {"B", Recognition}}
	if _, err := NewQueue(pgtype.UUID{}, cards); err == nil {
		t.Fatal("missing session ID")
	}
	q, err := NewQueue(testSession, cards)
	if err != nil {
		t.Fatal(err)
	}
	otherID := testSession
	otherID.Bytes[0]++
	other, err := NewQueue(otherID, cards)
	if err != nil {
		t.Fatal(err)
	}
	foreign, _ := other.Current()
	a, _ := q.Current()
	cards[0].EntryID = "changed"
	if a.Card.EntryID != "A" || foreign.ID == a.ID {
		t.Fatal(a, foreign)
	}
	before := q.Snapshot()
	if err := q.Rate(foreign.ID, scheduler.Good); !errors.Is(err, ErrWrongAttempt) {
		t.Fatal(err)
	}
	for _, rating := range []scheduler.Rating{0, 5} {
		if err := q.Rate(a.ID, rating); !errors.Is(err, ErrInvalidRating) {
			t.Fatal(err)
		}
	}
	if !reflect.DeepEqual(q.Snapshot(), before) {
		t.Fatal("rejected input changed queue")
	}
	rateNext(t, q, 0, Initial, scheduler.Again)
	if err := q.Rate(a.ID, scheduler.Good); !errors.Is(err, ErrWrongAttempt) {
		t.Fatal(err)
	}
	snap := q.Snapshot()
	snap.Cards[0].Initial = Assessment{}
	if q.Snapshot().Cards[0].Initial == (Assessment{}) {
		t.Fatal("snapshot aliases live state")
	}
	if _, ok := q.CardRetryState(-1); ok {
		t.Fatal("accepted invalid ordinal")
	}
}

func roundTrip(t *testing.T, q *Queue) *Queue {
	t.Helper()
	bytes, err := json.Marshal(q.Snapshot())
	if err != nil {
		t.Fatal(err)
	}
	var snapshot QueueSnapshot
	if err = json.Unmarshal(bytes, &snapshot); err != nil {
		t.Fatal(err)
	}
	restored, err := RestoreQueue(snapshot)
	if err != nil {
		t.Fatalf("restore %s: %v", bytes, err)
	}
	a, ok := q.Current()
	b, otherOK := restored.Current()
	if ok != otherOK || a != b || q.Progress() != restored.Progress() || q.Status() != restored.Status() ||
		!reflect.DeepEqual(q.Snapshot(), restored.Snapshot()) {
		t.Fatal("restore changed queue", a, b, snapshot)
	}
	return restored
}

func TestRestoreQueueRejectsInvalidCheckpoints(t *testing.T) {
	q := newTestQueue(t, "A", "A", "B")
	rateNext(t, q, 0, Initial, scheduler.Again)
	rateNext(t, q, 1, Initial, scheduler.Good)
	for name, damage := range map[string]func(*QueueSnapshot){
		"version":                func(s *QueueSnapshot) { s.Version++ },
		"duplicate sequence":     func(s *QueueSnapshot) { s.Cards[1].Initial.Sequence = 1 },
		"missing sequence":       func(s *QueueSnapshot) { s.Cards[1].Initial.Sequence = 3 },
		"invalid rating":         func(s *QueueSnapshot) { s.Cards[1].Initial.Rating = 8 },
		"unearned retry":         func(s *QueueSnapshot) { s.Cards[1].Retry1 = Assessment{3, scheduler.Good} },
		"same entry retry":       func(s *QueueSnapshot) { s.Cards[0].Retry1 = Assessment{3, scheduler.Good} },
		"rated exclusion":        func(s *QueueSnapshot) { s.Cards[1].Excluded = Initial },
		"wrong exclusion kind":   func(s *QueueSnapshot) { s.Cards[0].Excluded = Retry2 },
		"opposite still pending": func(s *QueueSnapshot) { s.Cards[1].Initial = Assessment{}; s.Cards[0].Excluded = Retry1 },
	} {
		t.Run(name, func(t *testing.T) {
			s := q.Snapshot()
			damage(&s)
			if _, err := RestoreQueue(s); !errors.Is(err, ErrInvalidQueue) {
				t.Fatal(err)
			}
		})
	}
}

// Check each transition independently against the observed effective ratings.
// Random Mixed inputs include adjacent opposite directions and uneven direction ratios.
func TestQueueProperties(t *testing.T) {
	for seed := int64(0); seed < 150; seed++ {
		t.Run(fmt.Sprint(seed), func(t *testing.T) {
			rng := rand.New(rand.NewSource(seed))
			var cards []Card
			for i := range 1 + rng.Intn(15) {
				id := fmt.Sprint(i)
				cards = append(cards, Card{id, Recognition})
				if rng.Intn(2) == 0 {
					cards = append(cards, Card{id, Recall})
				}
			}
			rng.Shuffle(len(cards), func(i, j int) { cards[i], cards[j] = cards[j], cards[i] })
			q, err := NewQueue(testSession, cards)
			if err != nil {
				t.Fatal(err)
			}
			ids := map[pgtype.UUID]bool{}
			counts := make([]int, len(cards))
			last := make(map[string]int)
			latest := make(map[Card]scheduler.Rating)
			excluded := map[string]bool{}
			initial, retries := 0, 0
			for step := 0; ; step++ {
				if step > 3*len(cards) {
					t.Fatal("queue did not terminate")
				}
				restored := roundTrip(t, q)
				a, ok := q.Current()
				p := q.Progress()
				if p.InitialSize != len(cards) || p.RatedInitial != initial || p.RatedRetries != retries || retries > len(cards) {
					t.Fatal(p)
				}
				if !ok {
					if p.PendingRetries != 0 || (q.Status() == QueueCompleted) != (initial == len(cards)) ||
						p.RatedInitial+p.ExcludedInitial != len(cards) {
						t.Fatal(p, q.Status())
					}
					for i, c := range cards {
						allowedKind := counts[i] == 1 || (counts[i] == 2 && initial == len(cards))
						if retries < len(cards) && !excluded[c.EntryID] && latest[c] == scheduler.Again &&
							allowedKind && initial+retries-last[c.EntryID] >= 1 {
							t.Fatalf("terminated with eligible retry for %+v", c)
						}
					}
					break
				}
				if a.Card != cards[a.Ordinal] || excluded[a.Card.EntryID] || ids[a.ID] {
					t.Fatal("invalid dispatch", a)
				}
				if rng.Intn(7) == 0 {
					c := a.Card
					if rng.Intn(2) == 0 {
						c = cards[rng.Intn(len(cards))]
					}
					if excluded[c.EntryID] {
						c = a.Card
					}
					excluded[c.EntryID] = true
					q.ExcludeEntry(c.EntryID)
					restored.ExcludeEntry(c.EntryID)
				} else {
					n := counts[a.Ordinal]
					if n >= 3 || a.Kind != ([...]AttemptKind{Initial, Retry1, Retry2})[n] {
						t.Fatal(a, n)
					}
					if n > 0 {
						gap := initial + retries - last[a.Card.EntryID]
						if latest[a.Card] != scheduler.Again || gap < 1 || (p.ExcludedInitial+initial < len(cards) && gap < 3) ||
							(n == 2 && initial != len(cards)) {
							t.Fatal("illegal retry", a, gap, p)
						}
						retries++
					} else {
						initial++
					}
					rating := scheduler.Again
					if rng.Intn(2) == 0 {
						rating = scheduler.Rating(1 + rng.Intn(4))
					}
					counts[a.Ordinal]++
					ids[a.ID], latest[a.Card], last[a.Card.EntryID] = true, rating, initial+retries
					if err := q.Rate(a.ID, rating); err != nil {
						t.Fatal(err)
					}
					if err := restored.Rate(a.ID, rating); err != nil {
						t.Fatal(err)
					}
				}
				if !reflect.DeepEqual(q.Snapshot(), restored.Snapshot()) {
					t.Fatal("continuations diverged")
				}
			}
		})
	}
}

func TestQueueAllAgain(t *testing.T) {
	cards := make([]Card, 10000)
	for i := range cards {
		cards[i] = Card{fmt.Sprint(i), Recognition}
	}
	q, err := NewQueue(testSession, cards)
	if err != nil {
		t.Fatal(err)
	}
	for n := 0; ; n++ {
		a, ok := q.Current()
		if !ok {
			break
		}
		if n >= 2*len(cards) {
			t.Fatal("retry budget exceeded")
		}
		if err := q.Rate(a.ID, scheduler.Again); err != nil {
			t.Fatal(err)
		}
	}
	if p := q.Progress(); p != (QueueProgress{InitialSize: len(cards), RatedInitial: len(cards), RatedRetries: len(cards)}) || q.Status() != QueueCompleted {
		t.Fatal(p)
	}
	roundTrip(t, q)
}
