// Package scheduler calculates one direction's FSRS memory at an explicit effective instant.
package scheduler

import (
	"errors"
	"math"
	"time"

	fsrs "github.com/open-spaced-repetition/go-fsrs/v4"
)

type Rating int

const (
	Again Rating = 1
	Hard  Rating = 2
	Good  Rating = 3
	Easy  Rating = 4

	Algorithm    = "FSRS-6"
	ParameterSet = "fsrs-6-published-defaults-21-v1"
	Policy       = "taotale-fsrs6-v1"
	retention    = 0.90
	maxDays      = 36_500
	day          = 24 * time.Hour
)

var (
	ErrClockRollback = errors.New("review instant precedes the last effective rating")
	ErrInvalidMemory = errors.New("invalid or incompatible practice memory")
	ErrInvalidTime   = errors.New("invalid practice instant")
)

// Memory is a replayable checkpoint. The caller supplies nil for a new direction.
type Memory struct {
	Algorithm    string    `json:"algorithm"`
	ParameterSet string    `json:"parameterSet"`
	Policy       string    `json:"policy"`
	Stability    float64   `json:"stability"`
	Difficulty   float64   `json:"difficulty"`
	LastReview   time.Time `json:"lastReview"`
	IntervalDays int       `json:"intervalDays"`
	Due          time.Time `json:"due"`
}

func validInstant(t time.Time) bool {
	return !t.IsZero() && t.UTC().Year() >= 1 && t.UTC().Year() <= 9999
}

// Validate also checks that a restored checkpoint belongs to this scheduling policy.
func (m Memory) Validate() error {
	if m.Algorithm != Algorithm || m.ParameterSet != ParameterSet || m.Policy != Policy ||
		!(m.Stability >= 0.001 && m.Stability <= maxDays && m.Difficulty >= 1 && m.Difficulty <= 10) ||
		m.IntervalDays < 1 || m.IntervalDays > maxDays || !validInstant(m.LastReview) || !validInstant(m.Due) ||
		m.LastReview.Nanosecond()%1000 != 0 || !m.Due.Equal(m.LastReview.Add(time.Duration(m.IntervalDays)*day)) {
		return ErrInvalidMemory
	}
	return nil
}

func elapsedDays(before Memory, at time.Time) (uint64, error) {
	if err := before.Validate(); err != nil {
		return 0, err
	}
	if !validInstant(at) {
		return 0, ErrInvalidTime
	}
	if at.Before(before.LastReview) {
		return 0, ErrClockRollback
	}
	// time.Duration saturates after about 292 years. Use absolute seconds
	// and account for the fractional second at the elapsed-day boundary.
	seconds := at.Unix() - before.LastReview.Unix()
	if at.Nanosecond() < before.LastReview.Nanosecond() {
		seconds--
	}
	return uint64(seconds / 86400), nil
}

// Review applies exactly one effective rating, including same-instant repetitions.
// Use the original rating instant when re-rating a restored Undo checkpoint.
func Review(before *Memory, rating Rating, at time.Time) (Memory, error) {
	if rating < Again || rating > Easy {
		return Memory{}, errors.New("invalid practice rating")
	}
	at = at.UTC().Truncate(time.Microsecond)
	if !validInstant(at) {
		return Memory{}, ErrInvalidTime
	}
	var previous *fsrs.MemoryState
	var elapsed uint64
	if before != nil {
		var err error
		elapsed, err = elapsedDays(*before, at)
		if err != nil {
			return Memory{}, err
		}
		previous = &fsrs.MemoryState{Stability: before.Stability, Difficulty: before.Difficulty}
	}
	// NextState is the memory-only API. It never starts learning steps or fuzzes.
	p := fsrs.DefaultParam()
	next := p.NextState(previous, retention, elapsed, fsrs.Rating(rating))
	if math.IsNaN(next.Interval) || math.IsInf(next.Interval, 0) || next.Interval <= 0 {
		return Memory{}, ErrInvalidMemory
	}
	days := int(min(max(math.RoundToEven(next.Interval), 1), maxDays))
	result := Memory{
		Algorithm: Algorithm, ParameterSet: ParameterSet, Policy: Policy,
		Stability: next.Memory.Stability, Difficulty: next.Memory.Difficulty,
		LastReview: at, IntervalDays: days, Due: at.Add(time.Duration(days) * day),
	}
	if err := result.Validate(); err != nil {
		return Memory{}, err
	}
	return result, nil
}

// Retrievability estimates recall at the given instant from the last effective rating.
func Retrievability(before Memory, at time.Time) (float64, error) {
	elapsed, err := elapsedDays(before, at.UTC())
	if err != nil {
		return 0, err
	}
	p := fsrs.DefaultParam()
	r := p.ForgettingCurve(float64(elapsed), before.Stability)
	if !(r > 0 && r <= 1) {
		return 0, ErrInvalidMemory
	}
	return r, nil
}
