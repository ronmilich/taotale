package persistence

import (
	"context"
	"encoding/base64"
	"encoding/binary"
	"encoding/json"
	"errors"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
	"taotale/backend/internal/persistence/queries"
	"taotale/backend/internal/practice"
)

type PracticeResults struct {
	Session PracticeSessionState
	practice.Assessments
	DifficultTotal int64
	DifficultCards json.RawMessage
	NextCursor     *string
}

// Fixed-width UUID, session version and zero-based offset in the ranked list.
func resultCursor(id pgtype.UUID, version int64, offset int64) string {
	data := binary.BigEndian.AppendUint64(id.Bytes[:], uint64(version))
	data = binary.BigEndian.AppendUint32(data, uint32(offset))
	return base64.RawURLEncoding.EncodeToString(data)
}

func resultOffset(s queries.PracticeSession, cursor string) (int32, error) {
	if cursor == "" {
		return 0, nil
	}
	if len(cursor) != base64.RawURLEncoding.EncodedLen(28) {
		return 0, practice.ErrInvalidConfig
	}
	data, err := base64.RawURLEncoding.Strict().DecodeString(cursor)
	if err != nil || len(data) != 28 || [16]byte(data) != s.ID.Bytes {
		return 0, practice.ErrInvalidConfig
	}
	if binary.BigEndian.Uint64(data[16:]) != uint64(s.Version) {
		return 0, sessionConflict("VERSION_CONFLICT", s)
	}
	offset := binary.BigEndian.Uint32(data[24:])
	if offset == 0 || offset >= uint32(s.InitialSize) {
		return 0, practice.ErrInvalidConfig
	}
	return int32(offset), nil
}

func (s Library) PracticeResults(ctx context.Context, id pgtype.UUID, cursor string, limit int) (result PracticeResults, err error) {
	if limit < 1 || limit > 100 {
		return result, practice.ErrInvalidConfig
	}
	err = pgx.BeginTxFunc(ctx, s.Pool, practiceReadOptions, func(tx pgx.Tx) error {
		q := queries.New(tx)
		row, err := q.GetPracticeSession(ctx, id)
		if errors.Is(err, pgx.ErrNoRows) {
			return &PracticeConflict{Code: "SESSION_NOT_FOUND"}
		}
		if err != nil {
			return err
		}
		offset, err := resultOffset(row, cursor)
		if err != nil {
			return err
		}
		if !row.EndedAt.Valid {
			return sessionConflict("INVALID_SESSION_STATE", row)
		}
		result.Session, err = loadPracticeState(ctx, q, row)
		if err != nil {
			return err
		}
		page, err := q.PracticeResultPage(ctx, queries.PracticeResultPageParams{SessionID: id, PageSize: int32(limit), PageOffset: offset})
		if err != nil {
			return err
		}
		if offset > 0 && int64(offset) >= page.DifficultTotal {
			return practice.ErrInvalidConfig
		}
		p := result.Session.Progress
		result.Initial = practice.Ratings{Again: page.Again, Hard: page.Hard, Good: page.Good, Easy: page.Easy}
		result.Attempts = p.RatedInitial + p.RatedRetries
		result.Recovered = page.Recovered
		result.DifficultCards = page.DifficultCards
		result.DifficultTotal = page.DifficultTotal
		if next := int64(offset) + int64(limit); next < page.DifficultTotal {
			value := resultCursor(id, row.Version, next)
			result.NextCursor = &value
		}
		return nil
	})
	return
}

type PracticeWorkload struct {
	Usable, Practiced, NeverRated, Due, Overdue, Future int64
	EligibleNew, RemainingAllowance                     int64
}

type PracticeStatistics struct {
	practice.Assessments
	Delayed, New, Early, Short practice.Sample
	Workload                   PracticeWorkload
	Outcomes                   queries.PracticeSessionOutcomesRow
	Days                       []queries.PracticeActivityDaysRow
	Cards                      []queries.PracticeHistoryByCardRow
}

// PracticeStatistics reports effective reviews in [from, until), including
// unfinished sessions. Coverage and scheduling are a live snapshot at now.
// Days retain each event's recorded date, even if the installation zone changed.
func (s Library) PracticeStatistics(ctx context.Context, language, direction string, from, until, now time.Time) (stats PracticeStatistics, err error) {
	cfg := practice.DefaultConfig(language, practice.Daily)
	cfg.Direction = direction
	if !cfg.Valid() || !from.Before(until) || now.IsZero() {
		return stats, practice.ErrInvalidConfig
	}
	err = pgx.BeginTxFunc(ctx, s.Pool, practiceReadOptions, func(tx pgx.Tx) error {
		q := queries.New(tx)
		if err := checkPracticeConfig(ctx, q, cfg); err != nil {
			return err
		}
		allowance, err := s.remainingAllowance(ctx, q, language, now)
		if err != nil {
			return err
		}
		c, err := matchCounts(ctx, q, cfg, now)
		if err != nil {
			return err
		}
		stats.Workload = PracticeWorkload{
			Usable: c.EligibleCards, Practiced: c.PracticedCards, NeverRated: c.EligibleCards - c.PracticedCards,
			Due: c.DueCards, Overdue: c.OverdueCards, Future: c.PracticedCards - c.DueCards,
			EligibleNew: min(c.NewLearning, int64(allowance)), RemainingAllowance: int64(allowance),
		}
		window := queries.PracticeActivityDaysParams{LanguageCode: language, Scope: direction,
			StartAt: pgtype.Timestamptz{Time: from, Valid: true}, EndAt: pgtype.Timestamptz{Time: until, Valid: true}}
		stats.Outcomes, err = q.PracticeSessionOutcomes(ctx, queries.PracticeSessionOutcomesParams(window))
		if err != nil {
			return err
		}
		stats.Days, err = q.PracticeActivityDays(ctx, window)
		if err != nil {
			return err
		}
		stats.Cards, err = q.PracticeHistoryByCard(ctx, queries.PracticeHistoryByCardParams{
			LanguageCode: language, Scope: direction, StartAt: window.StartAt, EndAt: window.EndAt})
		if err != nil {
			return err
		}
		for _, card := range stats.Cards {
			stats.Attempts += card.Attempts
			stats.Initial.Again += card.Again
			stats.Initial.Hard += card.Hard
			stats.Initial.Good += card.Good
			stats.Initial.Easy += card.Easy
			stats.Recovered += card.Recovered
			stats.Delayed.Add(card.DelayedSuccesses, card.Delayed)
			stats.New.Add(card.NewSuccesses, card.Introduced)
			stats.Early.Add(card.EarlySuccesses, card.Early)
			stats.Short.Add(card.ShortSuccesses, card.ShortInterval)
		}
		return nil
	})
	return
}
