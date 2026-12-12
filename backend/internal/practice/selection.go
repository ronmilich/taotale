// Package practice selects direction-specific cards and dispatches bounded session retries.
package practice

import (
	"cmp"
	"errors"
	"slices"
	"time"

	"github.com/jackc/pgx/v5/pgtype"
)

const (
	Daily       = "DAILY_REVIEW"
	Custom      = "CUSTOM"
	Recognition = "RECOGNITION"
	Recall      = "ACTIVE_RECALL"
	Mixed       = "MIXED"
	DefaultSize = "30"
)

var ErrNoEligibleCards = errors.New("no eligible practice cards")
var ErrInvalidConfig = errors.New("invalid practice configuration")

type Config struct {
	Language, Workflow, Direction, Size string
	Status                              string
	Topics, Items                       []pgtype.UUID
	MinimumFailures                     int
}

func DefaultConfig(language, workflow string) Config {
	status := "LEARNING"
	if workflow == Daily {
		status = "ALL"
	}
	return Config{Language: language, Workflow: workflow, Direction: Recognition, Size: DefaultSize, Status: status}
}

func ValidDirection(direction string) bool {
	return direction == Recognition || direction == Recall || direction == Mixed
}

var sizes = map[string]int{"10": 10, DefaultSize: 30, "50": 50, "100": 100, "ALL": 0}

func (c Config) Valid() bool {
	_, ok := sizes[c.Size]
	if !ok || !ValidDirection(c.Direction) {
		return false
	}
	if c.Workflow == Daily {
		return c.Status == "ALL" && len(c.Items) == 0 && len(c.Topics) == 0 && c.MinimumFailures == 0
	}
	return c.Workflow == Custom && c.MinimumFailures >= 0 && (c.Status == "LEARNING" || c.Status == "ACQUIRED" || c.Status == "ALL")
}

func (c Config) PlannedSize(eligible int) int {
	if c.Size == "ALL" {
		return eligible
	}
	return min(sizes[c.Size], eligible)
}

type Card struct {
	EntryID, Direction string
}

// A zero Due marks a never-rated direction. Candidates already match the
// vocabulary filters. Retrievability is evaluated once at the selection instant.
type Candidate struct {
	Card
	Created, Due   time.Time
	Retrievability float64
	Status         string
}

func (c Candidate) tier(at time.Time) int {
	switch {
	case c.Due.IsZero():
		return 1
	case c.Due.After(at):
		return 2
	default:
		return 0
	}
}

// Select ranks candidates in place. Membership is frozen before presentation spacing.
func Select(candidates []Candidate, config Config, at time.Time, remaining int) ([]Card, error) {
	if !config.Valid() {
		return nil, ErrInvalidConfig
	}
	slices.SortFunc(candidates, func(a, b Candidate) int {
		if n := cmp.Compare(a.tier(at), b.tier(at)); n != 0 {
			return n
		}
		if a.Due.IsZero() {
			if n := a.Created.Compare(b.Created); n != 0 {
				return n
			}
		} else {
			if n := cmp.Compare(a.Retrievability, b.Retrievability); n != 0 {
				return n
			}
			if n := a.Due.Compare(b.Due); n != 0 {
				return n
			}
		}
		return cmp.Or(cmp.Compare(a.EntryID, b.EntryID), cmp.Compare(a.Direction, b.Direction))
	})
	limit := config.PlannedSize(len(candidates))
	selected := make([]Card, 0, limit)
	for _, c := range candidates {
		if config.Workflow == Daily {
			if c.Due.After(at) {
				break
			}
			if c.Due.IsZero() {
				if remaining <= 0 {
					break
				}
				if c.Status != "LEARNING" {
					continue
				}
				remaining--
			}
		}
		selected = append(selected, c.Card)
		if len(selected) == limit {
			break
		}
	}
	if len(selected) == 0 {
		return nil, ErrNoEligibleCards
	}
	if config.Direction == Mixed {
		spaceMixed(selected)
	}
	return selected, nil
}

// Only the opposite directions of the last three entries can be blocked.
// Prefer the earliest unblocked card, or the longest attainable gap at the tail.
func spaceMixed(cards []Card) {
	for i := 1; i < len(cards); i++ {
		best, bestGap := i, -1
		for j := i; j < len(cards); j++ {
			gap := 0
			for k := i - 1; k >= 0 && gap < 3; k-- {
				if cards[k].EntryID == cards[j].EntryID {
					break
				}
				gap++
			}
			if gap > bestGap {
				best, bestGap = j, gap
			}
			if gap == min(i, 3) {
				break
			}
		}
		next := cards[best]
		copy(cards[i+1:best+1], cards[i:best])
		cards[i] = next
	}
}
