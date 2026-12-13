package persistence

import (
	"context"
	"encoding/json"
	"errors"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
	"taotale/backend/internal/persistence/queries"
	"taotale/backend/internal/practice"
	"taotale/backend/internal/practice/scheduler"
)

var practiceRatings = map[string]scheduler.Rating{
	"AGAIN": scheduler.Again, "HARD": scheduler.Hard,
	"GOOD": scheduler.Good, "EASY": scheduler.Easy,
}

func (s Library) applyPracticeAttempt(ctx context.Context, q *queries.Queries, session queries.PracticeSession, cmd PracticeCommand) (queries.PracticeSession, error) {
	if session.Status != "ACTIVE" {
		return session, sessionConflict("INVALID_SESSION_STATE", session)
	}
	if cmd.AttemptID != session.CurrentAttemptID {
		return session, sessionConflict("ATTEMPT_CONFLICT", session)
	}
	if cmd.Operation == PracticeRate && session.Phase.String != "REVEALED" {
		return session, sessionConflict("REVEAL_REQUIRED", session)
	}
	if cmd.Operation == PracticeReveal && session.Phase.String != "PROMPT" {
		return session, sessionConflict("INVALID_SESSION_STATE", session)
	}

	card, err := lockLiveCard(ctx, q, session, session.CurrentCardID)
	if err != nil {
		return session, err
	}
	if card.PendingKind != session.AttemptKind {
		return session, sessionConflict("ATTEMPT_CONFLICT", session)
	}
	if cmd.Operation == PracticeReveal {
		return q.RevealPracticeAttempt(ctx, session.ID)
	}
	return s.ratePracticeAttempt(ctx, q, session, card, cmd)
}

func lockLiveCard(ctx context.Context, q *queries.Queries, session queries.PracticeSession, id pgtype.UUID) (queries.PracticeSessionCard, error) {
	card, err := q.LockLivePracticeCard(ctx, queries.LockLivePracticeCardParams{
		SessionID: session.ID, ID: id, UserID: session.UserID, LanguageCode: session.LanguageCode})
	if errors.Is(err, pgx.ErrNoRows) {
		return card, sessionConflict("VOCABULARY_CHANGED", session)
	}
	return card, err
}

func lockReviewMemory(ctx context.Context, q *queries.Queries, card queries.PracticeSessionCard) (*scheduler.Memory, int64, error) {
	previous, err := q.LockPracticeMemory(ctx, queries.LockPracticeMemoryParams{
		VocabularyEntryID: card.VocabularyEntryID, Direction: card.Direction})
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, 0, nil
	}
	if err != nil {
		return nil, 0, err
	}
	return &scheduler.Memory{Algorithm: previous.Algorithm, ParameterSet: previous.ParameterSet, Policy: previous.Policy,
		Stability: previous.Stability, Difficulty: previous.Difficulty, LastReview: previous.LastReviewAt.Time.UTC(),
		IntervalDays: int(previous.IntervalDays), Due: previous.DueAt.Time.UTC()}, previous.Version, nil
}

func saveReviewMemory(ctx context.Context, q *queries.Queries, session queries.PracticeSession, card queries.PracticeSessionCard, m scheduler.Memory) (int64, error) {
	return q.PutPracticeMemory(ctx, queries.PutPracticeMemoryParams{
		VocabularyEntryID: card.VocabularyEntryID, Direction: card.Direction, UserID: session.UserID, LanguageCode: session.LanguageCode,
		Stability: m.Stability, Difficulty: m.Difficulty, Algorithm: m.Algorithm, ParameterSet: m.ParameterSet, Policy: m.Policy,
		LastReviewAt: pgtype.Timestamptz{Time: m.LastReview, Valid: true},
		IntervalDays: int32(m.IntervalDays), DueAt: pgtype.Timestamptz{Time: m.Due, Valid: true},
	})
}

func (s Library) ratePracticeAttempt(ctx context.Context, q *queries.Queries, session queries.PracticeSession, card queries.PracticeSessionCard, cmd PracticeCommand) (queries.PracticeSession, error) {
	review, err := q.LockPracticeReview(ctx, queries.LockPracticeReviewParams{SessionID: session.ID, AttemptID: cmd.AttemptID})
	correcting := err == nil
	if err != nil && !errors.Is(err, pgx.ErrNoRows) {
		return session, err
	}
	before, _, err := lockReviewMemory(ctx, q, card)
	if err != nil {
		return session, err
	}
	if before == nil && card.PendingKind.String != string(practice.Initial) {
		return session, scheduler.ErrInvalidMemory
	}

	now := time.Now().UTC().Truncate(time.Microsecond)
	at, sequence := now, session.NextSequence
	if correcting {
		if review.EffectiveRating.Valid || review.SessionCardID != card.ID || review.Kind != session.AttemptKind.String ||
			review.Sequence != session.NextSequence-1 {
			return session, sessionConflict("ATTEMPT_CONFLICT", session)
		}
		prior, err := priorReviewMemory(review)
		if err != nil || (prior == nil) != (before == nil) || (prior != nil && *prior != *before) {
			return session, scheduler.ErrInvalidMemory
		}
		at, sequence = review.ReviewedAt.Time.UTC(), review.Sequence
	}
	rating := practiceRatings[cmd.Rating]
	after, err := scheduler.Review(before, rating, at)
	if err != nil {
		return session, err
	}
	memory, err := json.Marshal(after)
	if err != nil {
		return session, err
	}
	if correcting {
		err = appendCorrection(ctx, q, session, cmd, memory)
	} else {
		err = s.insertPracticeReview(ctx, q, session, card, cmd, at, before, memory)
	}
	if err != nil {
		return session, err
	}
	version, err := saveReviewMemory(ctx, q, session, card, after)
	if err != nil {
		return session, err
	}
	retry := practice.RetryAfter(practice.AttemptKind(session.AttemptKind.String), rating)
	_, err = q.RecordPracticeExposure(ctx, queries.RecordPracticeExposureParams{ID: card.ID,
		PendingKind:          pgtype.Text{String: string(retry), Valid: retry != ""},
		LastExposureSequence: pgtype.Int8{Int64: sequence, Valid: true}})
	if err != nil {
		return session, err
	}
	return advancePractice(ctx, q, session, card, version, sequence, pgtype.Timestamptz{Time: now, Valid: true})
}

func (s Library) insertPracticeReview(ctx context.Context, q *queries.Queries, session queries.PracticeSession, card queries.PracticeSessionCard, cmd PracticeCommand, at time.Time, before *scheduler.Memory, memory []byte) error {
	day, err := s.PracticeCalendar.DayAt(at)
	if err != nil {
		return err
	}
	event := queries.InsertPracticeReviewParams{
		AttemptID: cmd.AttemptID, SessionID: session.ID, SessionCardID: card.ID,
		UserID: session.UserID, LanguageCode: session.LanguageCode, Sequence: session.NextSequence,
		Kind: session.AttemptKind.String, ReviewedAt: pgtype.Timestamptz{Time: at, Valid: true},
		TimezoneName: day.Zone, AfterMemory: memory,
		Word: card.Word, Meaning: card.Meaning, Reading: card.Reading, ContentRevision: card.ContentRevision,
		OriginalRating: cmd.Rating, OriginalMutationKey: cmd.Key,
	}
	if err := event.LocalDay.Scan(day.Date); err != nil {
		return err
	}
	// SQL NULL marks the direction's first effective introduction in either workflow.
	if before != nil {
		event.PreviousReviewAt = pgtype.Timestamptz{Time: before.LastReview, Valid: true}
		event.PreviousDueAt = pgtype.Timestamptz{Time: before.Due, Valid: true}
		event.BeforeMemory, err = json.Marshal(before)
		if err != nil {
			return err
		}
	}
	inserted, err := q.InsertPracticeReview(ctx, event)
	if err == nil && inserted != 1 {
		return sessionConflict("ATTEMPT_CONFLICT", session)
	}
	return err
}

// The referenced review holds the prior memory and original attempt identity.
// Only the rated slot changed. Reverting its exposure restores its FIFO position.
type practiceUndoV1 struct {
	Version          int         `json:"version"`
	MemoryVersion    int64       `json:"memoryVersion"`
	PreviousExposure pgtype.Int8 `json:"previousExposure"`
}

func advancePractice(ctx context.Context, q *queries.Queries, session queries.PracticeSession, card queries.PracticeSessionCard, memoryVersion, sequence int64, at pgtype.Timestamptz) (queries.PracticeSession, error) {
	checkpoint, err := json.Marshal(practiceUndoV1{Version: 1, MemoryVersion: memoryVersion, PreviousExposure: card.LastExposureSequence})
	if err != nil {
		return session, err
	}
	return dispatchPractice(ctx, q, session, queries.AdvancePracticeSessionParams{
		ID: session.ID, Status: session.Status, NextSequence: sequence + 1,
		UndoAttemptID: session.CurrentAttemptID, UndoCheckpoint: checkpoint,
	}, at)
}

// Ratings and invalidations use the same ordering and completion rules.
// Only ratings allocate a sequence and open a new Undo window.
func dispatchPractice(ctx context.Context, q *queries.Queries, session queries.PracticeSession, update queries.AdvancePracticeSessionParams, at pgtype.Timestamptz) (queries.PracticeSession, error) {
	progress, err := q.GetPracticeProgress(ctx, session.ID)
	if err != nil {
		return session, err
	}
	candidates, err := q.PracticeDispatchCandidates(ctx, session.ID)
	if err != nil {
		return session, err
	}
	counts := practice.QueueProgress{InitialSize: int(session.InitialSize), RatedInitial: int(progress.RatedInitial), RatedRetries: int(progress.RatedRetries)}
	next := practice.Dispatch(counts, func(kind practice.AttemptKind, gap int) *queries.PracticeDispatchCandidatesRow {
		for i, candidate := range candidates {
			if candidate.PendingKind.String == string(kind) && candidate.Gap >= int64(gap) {
				return &candidates[i]
			}
		}
		return nil
	})
	if next != nil {
		update.CurrentCardID = next.ID
		update.AttemptKind = next.PendingKind
		update.CurrentAttemptID = practice.AttemptID(session.ID, int(next.InitialOrdinal), practice.AttemptKind(next.PendingKind.String))
		update.Phase = pgtype.Text{String: "PROMPT", Valid: true}
	} else {
		update.EndedAt = at
		update.Status = "COMPLETED"
		if counts.RatedInitial < counts.InitialSize {
			if progress.RatedInitial+progress.ExcludedInitial != int64(session.InitialSize) {
				return session, practice.ErrInvalidQueue
			}
			update.Status = "ENDED_EARLY"
			update.UndoAttemptID = pgtype.UUID{}
			update.UndoCheckpoint = nil
		}
	}
	return q.AdvancePracticeSession(ctx, update)
}
