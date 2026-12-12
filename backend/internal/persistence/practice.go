package persistence

import (
	"context"
	"errors"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
	"taotale/backend/internal/persistence/queries"
	"taotale/backend/internal/practice"
	"taotale/backend/internal/practice/scheduler"
)

// Match Go's strings.TrimSpace even in a database initialized with the C locale.
const practiceWhitespace = " \t\n\v\f\r\u0085\u00a0\u1680\u2000\u2001\u2002\u2003\u2004\u2005\u2006\u2007\u2008\u2009\u200a\u2028\u2029\u202f\u205f\u3000"

func matchCounts(ctx context.Context, q *queries.Queries, c practice.Config, at time.Time) (queries.CountPracticeMatchesRow, error) {
	return q.CountPracticeMatches(ctx, queries.CountPracticeMatchesParams{
		LanguageCode: c.Language, PracticeDirection: c.Direction, PracticeStatus: c.Status, Whitespace: practiceWhitespace,
		Topics: c.Topics, Items: c.Items, Failures: int64(c.MinimumFailures),
		SelectionTime: pgtype.Timestamptz{Time: at, Valid: !at.IsZero()},
	})
}

type PracticePreview struct {
	MatchingEntries    int `json:"matchingEntries"`
	EligibleCards      int `json:"eligibleCards"`
	PlannedInitialSize int `json:"plannedInitialSize"`
}

type PracticeSummary struct {
	UsableEntries, DueCards, EligibleNewCards, RemainingAllowance int
	Unfinished                                                    *queries.GetUnfinishedPracticeRow
}

func checkPracticeConfig(ctx context.Context, q *queries.Queries, c practice.Config) error {
	if !c.Valid() {
		return practice.ErrInvalidConfig
	}
	_, err := q.CheckPracticeLanguage(ctx, c.Language)
	return missing(err, ErrUnsupportedLanguage)
}

var practiceReadOptions = pgx.TxOptions{IsoLevel: pgx.RepeatableRead, AccessMode: pgx.ReadOnly}

func (s Library) PreviewPractice(ctx context.Context, c practice.Config) (PracticePreview, error) {
	var p PracticePreview
	err := pgx.BeginTxFunc(ctx, s.Pool, practiceReadOptions, func(tx pgx.Tx) error {
		q := queries.New(tx)
		if err := checkPracticeConfig(ctx, q, c); err != nil {
			return err
		}
		counts, err := matchCounts(ctx, q, c, time.Time{})
		p.MatchingEntries, p.EligibleCards = int(counts.MatchingEntries), int(counts.EligibleCards)
		return err
	})
	p.PlannedInitialSize = c.PlannedSize(p.EligibleCards)
	return p, err
}

func (s Library) remainingAllowance(ctx context.Context, q *queries.Queries, language string, at time.Time) (int, error) {
	day, err := s.PracticeCalendar.DayAt(at)
	if err != nil {
		return 0, err
	}
	var date pgtype.Date
	if err := date.Scan(day.Date); err != nil {
		return 0, err
	}
	used, err := q.CountPracticeIntroductions(ctx, queries.CountPracticeIntroductionsParams{LanguageCode: language, LocalDay: date})
	return int(max(0, 10-used)), err
}

func (s Library) DailyPracticeSummary(ctx context.Context, c practice.Config, at time.Time) (PracticeSummary, error) {
	var summary PracticeSummary
	err := pgx.BeginTxFunc(ctx, s.Pool, practiceReadOptions, func(tx pgx.Tx) error {
		q := queries.New(tx)
		if err := checkPracticeConfig(ctx, q, c); err != nil {
			return err
		}
		remaining, err := s.remainingAllowance(ctx, q, c.Language, at)
		if err != nil {
			return err
		}
		summary.RemainingAllowance = remaining
		counts, err := matchCounts(ctx, q, c, at)
		if err != nil {
			return err
		}
		summary.UsableEntries, summary.DueCards = int(counts.MatchingEntries), int(counts.DueCards)
		summary.EligibleNewCards = min(int(counts.NewLearning), remaining)
		unfinished, err := q.GetUnfinishedPractice(ctx)
		if errors.Is(err, pgx.ErrNoRows) {
			return nil
		}
		if err == nil {
			summary.Unfinished = &unfinished
		}
		return err
	})
	return summary, err
}

// SelectInitial recomputes membership inside the caller's admission transaction.
// The caller supplies its authoritative instant after acquiring the owner lock.
func (s Library) SelectInitial(ctx context.Context, tx pgx.Tx, c practice.Config, at time.Time) ([]practice.Card, error) {
	q := queries.New(tx)
	if err := checkPracticeConfig(ctx, q, c); err != nil {
		return nil, err
	}
	remaining := 0
	if c.Workflow == practice.Daily {
		var err error
		remaining, err = s.remainingAllowance(ctx, q, c.Language, at)
		if err != nil {
			return nil, err
		}
	}
	rows, err := q.ListPracticeCandidates(ctx, queries.ListPracticeCandidatesParams{
		LanguageCode: c.Language, PracticeDirection: c.Direction, PracticeStatus: c.Status, Whitespace: practiceWhitespace,
		Topics: c.Topics, Items: c.Items, Failures: int64(c.MinimumFailures), Daily: c.Workflow == practice.Daily,
		SelectionTime: pgtype.Timestamptz{Time: at, Valid: true}, Remaining: int32(remaining),
	})
	if err != nil {
		return nil, err
	}
	candidates := make([]practice.Candidate, len(rows))
	for i, row := range rows {
		card := practice.Candidate{Card: practice.Card{EntryID: row.EntryID, Direction: row.CardDirection}, Status: row.Status, Created: row.CreatedAt.Time}
		if row.DueAt.Valid {
			card.Due = row.DueAt.Time
			m := scheduler.Memory{Due: card.Due, LastReview: row.LastReviewAt.Time, IntervalDays: int(row.IntervalDays),
				Stability: row.Stability, Difficulty: row.Difficulty, Algorithm: row.Algorithm, ParameterSet: row.ParameterSet, Policy: row.Policy}
			card.Retrievability, err = scheduler.Retrievability(m, at)
			if err != nil {
				return nil, err
			}
		}
		candidates[i] = card
	}
	return practice.Select(candidates, c, at, remaining)
}
