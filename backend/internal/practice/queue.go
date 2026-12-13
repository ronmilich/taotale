package practice

import (
	"container/list"
	"crypto/sha256"
	"encoding/binary"
	"errors"

	"github.com/jackc/pgx/v5/pgtype"
	"taotale/backend/internal/practice/scheduler"
)

type AttemptKind string

const (
	Initial AttemptKind = "INITIAL"
	Retry1  AttemptKind = "RETRY_1"
	Retry2  AttemptKind = "RETRY_2"
)

var (
	ErrInvalidQueue  = errors.New("invalid practice queue")
	ErrWrongAttempt  = errors.New("not the current practice attempt")
	ErrInvalidRating = errors.New("invalid practice rating")
)

type Attempt struct {
	ID      pgtype.UUID
	Card    Card
	Ordinal int
	Kind    AttemptKind
}

// Each sequence is the one-based position of an effective rating in this session.
// A zero sequence denotes an unrated attempt.
type Assessment struct {
	Sequence int              `json:"sequence"`
	Rating   scheduler.Rating `json:"rating"`
}

type QueueCard struct {
	Card     Card        `json:"card"`
	Initial  Assessment  `json:"initial"`
	Retry1   Assessment  `json:"retry1"`
	Retry2   Assessment  `json:"retry2"`
	Excluded AttemptKind `json:"excluded,omitempty"`
}

// A checkpoint contains the effective state of the original ordered cards.
// The dispatch lists and their ordering are derived from these rows on restore.
type QueueSnapshot struct {
	Version   int         `json:"version"`
	SessionID pgtype.UUID `json:"sessionId"`
	Cards     []QueueCard `json:"cards"`
}

type QueueProgress struct {
	InitialSize, RatedInitial, RatedRetries          int
	PendingRetries, ExcludedInitial, ExcludedRetries int
}

type QueueStatus string

const (
	QueueActive     QueueStatus = "ACTIVE"
	QueueCompleted  QueueStatus = "COMPLETED"
	QueueEndedEarly QueueStatus = "ENDED_EARLY"
)

// RetryState describes the outcome of retry demand for one direction.
type RetryState string

const (
	NoRetry        RetryState = ""
	RetryPending   RetryState = "PENDING"
	RetryDeferred  RetryState = "DEFERRED"
	RetryExhausted RetryState = "EXHAUSTED"
	RetryExcluded  RetryState = "EXCLUDED"
)

type queueSlot struct {
	QueueCard
	node    *list.Element
	pending AttemptKind
}

// Queue uses only the ordered M10 selection and effective ratings. Its caller
// owns the transaction, prompt phase, wall clock and memory updates.
type Queue struct {
	sessionID              pgtype.UUID
	slots                  []queueSlot
	byEntry                map[string][]int
	lastExposure           map[string]int
	initial, first, second list.List // initial ordinal or FIFO order of the triggering Again
	progress               QueueProgress
}

func NewQueue(sessionID pgtype.UUID, cards []Card) (*Queue, error) {
	if !sessionID.Valid {
		return nil, ErrInvalidQueue
	}
	if len(cards) == 0 {
		return nil, ErrNoEligibleCards
	}
	q := &Queue{sessionID: sessionID, slots: make([]queueSlot, len(cards)),
		byEntry: make(map[string][]int), lastExposure: make(map[string]int),
		progress: QueueProgress{InitialSize: len(cards)}}
	for i, c := range cards {
		if c.EntryID == "" || (c.Direction != Recognition && c.Direction != Recall) {
			return nil, ErrInvalidQueue
		}
		for _, other := range q.byEntry[c.EntryID] {
			if q.slots[other].Card.Direction == c.Direction {
				return nil, ErrInvalidQueue
			}
		}
		q.byEntry[c.EntryID] = append(q.byEntry[c.EntryID], i)
		q.slots[i].Card = c
		q.enqueue(i, Initial)
	}
	return q, nil
}

func (q *Queue) work(kind AttemptKind) *list.List {
	switch kind {
	case Initial:
		return &q.initial
	case Retry1:
		return &q.first
	case Retry2:
		return &q.second
	default:
		panic("unknown practice attempt kind")
	}
}

func (q *Queue) enqueue(i int, kind AttemptKind) {
	q.slots[i].node = q.work(kind).PushBack(i)
	q.slots[i].pending = kind
}

func (q *Queue) remove(i int) {
	slot := &q.slots[i]
	q.work(slot.pending).Remove(slot.node)
	slot.node, slot.pending = nil, ""
}

func (q *Queue) rated() int { return q.progress.RatedInitial + q.progress.RatedRetries }

func (q *Queue) spaced(work *list.List, gap int) *list.Element {
	// Only directions of the last three rated entries can miss the target.
	for e := work.Front(); e != nil; e = e.Next() {
		entry := q.slots[e.Value.(int)].Card.EntryID
		if q.rated()-q.lastExposure[entry] >= gap {
			return e
		}
	}
	return nil
}

func (q *Queue) next() *list.Element {
	return Dispatch(q.progress, func(kind AttemptKind, gap int) *list.Element {
		return q.spaced(q.work(kind), gap)
	})
}

// Dispatch shares the priority and budget rules between the in-memory queue
// and persisted sessions. first returns the earliest candidate meeting gap.
func Dispatch[T any](progress QueueProgress, first func(AttemptKind, int) *T) *T {
	if progress.RatedRetries >= progress.InitialSize {
		return first(Initial, 0)
	}
	if e := first(Retry1, 3); e != nil {
		return e
	}
	if e := first(Initial, 0); e != nil {
		return e
	}
	if e := first(Retry1, 1); e != nil {
		return e
	}
	if progress.RatedInitial == progress.InitialSize {
		if e := first(Retry2, 3); e != nil {
			return e
		}
		return first(Retry2, 1)
	}
	return nil
}

// The session UUID namespaces an ordinal/kind pair. This UUIDv8 stays the
// same through reload or correction, without drawing randomness on dispatch.
func AttemptID(session pgtype.UUID, ordinal int, kind AttemptKind) pgtype.UUID {
	name := binary.BigEndian.AppendUint64(session.Bytes[:], uint64(ordinal))
	digest := sha256.Sum256(append(name, []byte(kind)...))
	id := pgtype.UUID{Bytes: [16]byte(digest[:16]), Valid: true}
	id.Bytes[6] = (id.Bytes[6] & 0x0f) | 0x80
	id.Bytes[8] = (id.Bytes[8] & 0x3f) | 0x80
	return id
}

func (q *Queue) Current() (Attempt, bool) {
	e := q.next()
	if e == nil {
		return Attempt{}, false
	}
	i := e.Value.(int)
	slot := &q.slots[i]
	return Attempt{ID: AttemptID(q.sessionID, i, slot.pending), Ordinal: i, Kind: slot.pending, Card: slot.Card}, true
}

func (q *Queue) Status() QueueStatus {
	if q.next() != nil {
		return QueueActive
	}
	if q.progress.RatedInitial == len(q.slots) {
		return QueueCompleted
	}
	return QueueEndedEarly
}

func (q *Queue) Progress() QueueProgress {
	p := q.progress
	if p.RatedRetries < len(q.slots) && q.next() != nil {
		p.PendingRetries = q.first.Len()
		if p.ExcludedInitial == 0 {
			p.PendingRetries += q.second.Len()
		}
	}
	return p
}

// CardRetryState distinguishes an unperformed retry from an assessment.
// The ordinal addresses the same selected card throughout the session.
func (q *Queue) CardRetryState(ordinal int) (RetryState, bool) {
	if ordinal < 0 || ordinal >= len(q.slots) {
		return NoRetry, false
	}
	s := &q.slots[ordinal]
	switch {
	case s.Excluded == Retry1 || s.Excluded == Retry2:
		return RetryExcluded, true
	case s.Retry2.Rating == scheduler.Again:
		return RetryExhausted, true
	case s.pending != Retry1 && s.pending != Retry2:
		return NoRetry, true
	case q.progress.RatedRetries == len(q.slots):
		return RetryExhausted, true
	case (s.pending == Retry2 && q.progress.ExcludedInitial > 0) || q.next() == nil:
		return RetryDeferred, true
	default:
		return RetryPending, true
	}
}

func (q *Queue) Rate(id pgtype.UUID, rating scheduler.Rating) error {
	if rating < scheduler.Again || rating > scheduler.Easy {
		return ErrInvalidRating
	}
	current, ok := q.Current()
	if !ok || current.ID != id {
		return ErrWrongAttempt
	}
	q.record(current.Ordinal, rating)
	return nil
}

func RetryAfter(kind AttemptKind, rating scheduler.Rating) AttemptKind {
	if rating == scheduler.Again {
		switch kind {
		case Initial:
			return Retry1
		case Retry1:
			return Retry2
		}
	}
	return ""
}

func (q *Queue) record(i int, rating scheduler.Rating) {
	slot := &q.slots[i]
	kind := slot.pending
	q.remove(i)
	a := Assessment{Sequence: q.rated() + 1, Rating: rating}
	q.lastExposure[slot.Card.EntryID] = a.Sequence
	switch kind {
	case Initial:
		q.progress.RatedInitial++
		slot.Initial = a
	case Retry1:
		q.progress.RatedRetries++
		slot.Retry1 = a
	case Retry2:
		q.progress.RatedRetries++
		slot.Retry2 = a
	}
	if retry := RetryAfter(kind, rating); retry != "" {
		q.enqueue(i, retry)
	}
}

// ExcludeEntry invalidates remaining work in both directions of the entry.
// An exclusion does not consume a rating sequence or provide retry spacing.
func (q *Queue) ExcludeEntry(entryID string) {
	if q.Status() != QueueActive {
		return
	}
	// Evaluate both directions against the coverage possible before this edit.
	secondPossible := q.progress.ExcludedInitial == 0
	for _, i := range q.byEntry[entryID] {
		kind := q.slots[i].pending
		if kind == "" {
			continue
		}
		if kind != Initial && (q.progress.RatedRetries == len(q.slots) || (kind == Retry2 && !secondPossible)) {
			continue
		}
		q.exclude(i)
	}
}

func (q *Queue) exclude(i int) {
	slot := &q.slots[i]
	slot.Excluded = slot.pending
	if slot.pending == Initial {
		q.progress.ExcludedInitial++
	} else {
		q.progress.ExcludedRetries++
	}
	q.remove(i)
}

func (q *Queue) Snapshot() QueueSnapshot {
	cards := make([]QueueCard, len(q.slots))
	for i := range q.slots {
		cards[i] = q.slots[i].QueueCard
	}
	return QueueSnapshot{Version: 1, SessionID: q.sessionID, Cards: cards}
}
