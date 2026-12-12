package practice

import "taotale/backend/internal/practice/scheduler"

// RestoreQueue validates a checkpoint against the same dispatcher used by Rate.
// Reconstruction is linear in the admitted cards and their bounded assessments.
// It needs neither vocabulary lookups nor a new selection or attempt identity.
func RestoreQueue(s QueueSnapshot) (*Queue, error) {
	if s.Version != 1 || len(s.Cards) == 0 {
		return nil, ErrInvalidQueue
	}
	selected := make([]Card, len(s.Cards))
	count := 0
	for i, row := range s.Cards {
		selected[i] = row.Card
		for _, a := range [...]Assessment{row.Initial, row.Retry1, row.Retry2} {
			if a.Sequence != 0 {
				count++
			}
		}
	}
	if count > 2*len(selected) {
		return nil, ErrInvalidQueue
	}
	q, err := NewQueue(s.SessionID, selected)
	if err != nil {
		return nil, err
	}

	// Unrated exclusions contribute no exposure or budget. Removing them as
	// soon as their kind becomes pending preserves the relative order of
	// performed attempts, without requiring an exclusion timestamp.
	type recorded struct {
		ordinal int
		kind    AttemptKind
		rating  scheduler.Rating
	}
	ratings := make([]recorded, count)
	for i, row := range s.Cards {
		for k, a := range [...]Assessment{row.Initial, row.Retry1, row.Retry2} {
			if a == (Assessment{}) {
				continue
			}
			if a.Sequence < 1 || a.Sequence > count || ratings[a.Sequence-1].kind != "" ||
				a.Rating < scheduler.Again || a.Rating > scheduler.Easy {
				return nil, ErrInvalidQueue
			}
			kind := [...]AttemptKind{Initial, Retry1, Retry2}[k]
			ratings[a.Sequence-1] = recorded{i, kind, a.Rating}
		}
		if row.Excluded == Initial {
			q.exclude(i)
		}
	}
	for _, r := range ratings {
		e := q.next()
		if e == nil || e.Value.(int) != r.ordinal || q.slots[r.ordinal].pending != r.kind {
			return nil, ErrInvalidQueue
		}
		q.record(r.ordinal, r.rating)
		want := s.Cards[r.ordinal].Excluded
		if want != "" && q.slots[r.ordinal].pending == want {
			q.exclude(r.ordinal)
		}
	}
	for i, row := range s.Cards {
		if row.Excluded != q.slots[i].Excluded {
			return nil, ErrInvalidQueue
		}
		if row.Excluded != "" {
			for _, other := range q.byEntry[row.Card.EntryID] {
				kind := q.slots[other].pending
				state, _ := q.CardRetryState(other)
				if kind == Initial || state == RetryPending {
					return nil, ErrInvalidQueue
				}
			}
		}
	}
	return q, nil
}
