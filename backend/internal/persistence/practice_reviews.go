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

	card, err := q.LockLivePracticeCard(ctx, queries.LockLivePracticeCardParams{
		SessionID: session.ID, ID: session.CurrentCardID, UserID: session.UserID, LanguageCode: session.LanguageCode})
	if errors.Is(err, pgx.ErrNoRows) {
		return session, sessionConflict("VOCABULARY_CHANGED", session)
	}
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

func (s Library) ratePracticeAttempt(ctx context.Context, q *queries.Queries, session queries.PracticeSession, card queries.PracticeSessionCard, cmd PracticeCommand) (queries.PracticeSession, error) {
	previous, err := q.LockPracticeMemory(ctx, queries.LockPracticeMemoryParams{
		VocabularyEntryID: card.VocabularyEntryID, Direction: card.Direction})
	var before *scheduler.Memory
	switch {
	case err == nil:
		before = &scheduler.Memory{Algorithm: previous.Algorithm, ParameterSet: previous.ParameterSet, Policy: previous.Policy,
			Stability: previous.Stability, Difficulty: previous.Difficulty, LastReview: previous.LastReviewAt.Time.UTC(),
			IntervalDays: int(previous.IntervalDays), Due: previous.DueAt.Time.UTC()}
	case !errors.Is(err, pgx.ErrNoRows):
		return session, err
	case card.PendingKind.String != string(practice.Initial):
		return session, scheduler.ErrInvalidMemory
	}

	at := time.Now().UTC().Truncate(time.Microsecond)
	rating := practiceRatings[cmd.Rating]
	after, err := scheduler.Review(before, rating, at)
	if err != nil {
		return session, err
	}
	day, err := s.PracticeCalendar.DayAt(at)
	if err != nil {
		return session, err
	}
	event := queries.InsertPracticeReviewParams{
		AttemptID: cmd.AttemptID, SessionID: session.ID, SessionCardID: card.ID,
		UserID: session.UserID, LanguageCode: session.LanguageCode, Sequence: session.NextSequence,
		Kind: session.AttemptKind.String, ReviewedAt: pgtype.Timestamptz{Time: at, Valid: true},
		TimezoneName: day.Zone, PreviousReviewAt: previous.LastReviewAt, PreviousDueAt: previous.DueAt,
		Word: card.Word, Meaning: card.Meaning, Reading: card.Reading, ContentRevision: card.ContentRevision,
		OriginalRating: cmd.Rating, OriginalMutationKey: cmd.Key,
	}
	if err := event.LocalDay.Scan(day.Date); err != nil {
		return session, err
	}
	// SQL NULL marks the direction's first effective introduction in either workflow.
	if before != nil {
		event.BeforeMemory, err = json.Marshal(before)
		if err != nil {
			return session, err
		}
	}
	event.AfterMemory, err = json.Marshal(after)
	if err != nil {
		return session, err
	}
	inserted, err := q.InsertPracticeReview(ctx, event)
	if err != nil {
		return session, err
	}
	if inserted != 1 {
		return session, sessionConflict("ATTEMPT_CONFLICT", session)
	}
	version, err := q.PutPracticeMemory(ctx, queries.PutPracticeMemoryParams{
		VocabularyEntryID: card.VocabularyEntryID, Direction: card.Direction, UserID: session.UserID, LanguageCode: session.LanguageCode,
		Stability: after.Stability, Difficulty: after.Difficulty, Algorithm: after.Algorithm,
		ParameterSet: after.ParameterSet, Policy: after.Policy, LastReviewAt: event.ReviewedAt,
		IntervalDays: int32(after.IntervalDays), DueAt: pgtype.Timestamptz{Time: after.Due, Valid: true},
	})
	if err != nil {
		return session, err
	}
	retry := practice.RetryAfter(practice.AttemptKind(event.Kind), rating)
	_, err = q.RecordPracticeExposure(ctx, queries.RecordPracticeExposureParams{ID: card.ID,
		PendingKind:          pgtype.Text{String: string(retry), Valid: retry != ""},
		LastExposureSequence: pgtype.Int8{Int64: event.Sequence, Valid: true}})
	if err != nil {
		return session, err
	}
	return advancePractice(ctx, q, session, card, version, event.ReviewedAt)
}

// The referenced review holds the prior memory and original attempt identity.
// Only the rated slot changed. Reverting its exposure restores its FIFO position.
type practiceUndoV1 struct {
	Version          int         `json:"version"`
	MemoryVersion    int64       `json:"memoryVersion"`
	PreviousExposure pgtype.Int8 `json:"previousExposure"`
}

func advancePractice(ctx context.Context, q *queries.Queries, session queries.PracticeSession, card queries.PracticeSessionCard, memoryVersion int64, at pgtype.Timestamptz) (queries.PracticeSession, error) {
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
			if candidate.PendingKind.String == string(kind) && session.NextSequence-candidate.Exposure >= int64(gap) {
				return &candidates[i]
			}
		}
		return nil
	})
	update := queries.AdvancePracticeSessionParams{ID: session.ID, Status: "ACTIVE", UndoAttemptID: session.CurrentAttemptID}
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
		}
	}
	if update.UndoAttemptID.Valid {
		update.UndoCheckpoint, err = json.Marshal(practiceUndoV1{Version: 1, MemoryVersion: memoryVersion, PreviousExposure: card.LastExposureSequence})
		if err != nil {
			return session, err
		}
	}
	return q.AdvancePracticeSession(ctx, update)
}
