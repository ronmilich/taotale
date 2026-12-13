package persistence

import (
	"context"
	"encoding/json"
	"errors"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
	"taotale/backend/internal/persistence/queries"
	"taotale/backend/internal/practice"
	"taotale/backend/internal/practice/scheduler"
)

func priorReviewMemory(review queries.LockPracticeReviewRow) (*scheduler.Memory, error) {
	if review.BeforeMemory == nil && !review.PreviousReviewAt.Valid && review.Kind == string(practice.Initial) {
		return nil, nil
	}
	var prior scheduler.Memory
	if json.Unmarshal(review.BeforeMemory, &prior) != nil || prior.Validate() != nil ||
		!prior.LastReview.Equal(review.PreviousReviewAt.Time) || !prior.Due.Equal(review.PreviousDueAt.Time) {
		return nil, scheduler.ErrInvalidMemory
	}
	return &prior, nil
}

func appendCorrection(ctx context.Context, q *queries.Queries, session queries.PracticeSession, cmd PracticeCommand, memory []byte) error {
	n, err := q.AppendPracticeCorrection(ctx, queries.AppendPracticeCorrectionParams{
		AttemptID: cmd.AttemptID, MutationKey: cmd.Key, AppliedVersion: session.Version + 1,
		Rating: pgtype.Text{String: cmd.Rating, Valid: cmd.Operation == PracticeRate}, Memory: memory,
	})
	if err == nil && n != 1 {
		// A deliberate correction needs a new key even after the receipt expires.
		return sessionConflict("IDEMPOTENCY_KEY_REUSED", session)
	}
	return err
}

func undoPracticeAttempt(ctx context.Context, q *queries.Queries, session queries.PracticeSession, cmd PracticeCommand) (queries.PracticeSession, error) {
	if session.Status == "PAUSED" {
		return session, sessionConflict("INVALID_SESSION_STATE", session)
	}
	beforeReveal := session.Status == "ACTIVE" && session.Phase.String == "PROMPT"
	if !session.UndoAttemptID.Valid || (!beforeReveal && session.Status != "COMPLETED") {
		return session, sessionConflict("UNDO_NOT_AVAILABLE", session)
	}
	if cmd.AttemptID != session.UndoAttemptID {
		return session, sessionConflict("ATTEMPT_CONFLICT", session)
	}
	review, err := q.LockPracticeReview(ctx, queries.LockPracticeReviewParams{SessionID: session.ID, AttemptID: cmd.AttemptID})
	if errors.Is(err, pgx.ErrNoRows) {
		return session, sessionConflict("UNDO_NOT_AVAILABLE", session)
	}
	if err != nil {
		return session, err
	}
	if !review.EffectiveRating.Valid || review.Sequence != session.NextSequence-1 {
		return session, sessionConflict("UNDO_NOT_AVAILABLE", session)
	}
	card, err := lockLiveCard(ctx, q, session, review.SessionCardID)
	if err != nil {
		return session, err
	}
	var checkpoint practiceUndoV1
	kind := practice.AttemptKind(review.Kind)
	previous := pgtype.Int8{Int64: review.PriorExposure, Valid: kind != practice.Initial}
	if json.Unmarshal(session.UndoCheckpoint, &checkpoint) != nil || checkpoint.Version != 1 ||
		checkpoint.PreviousExposure != previous || previous.Valid && previous.Int64 == 0 ||
		!card.LastExposureSequence.Valid || card.LastExposureSequence.Int64 != review.Sequence ||
		card.PendingKind.String != string(practice.RetryAfter(kind, practiceRatings[review.EffectiveRating.String])) {
		return session, sessionConflict("UNDO_NOT_AVAILABLE", session)
	}
	live, version, err := lockReviewMemory(ctx, q, card)
	if err != nil {
		return session, err
	}
	var after scheduler.Memory
	if live == nil || version != checkpoint.MemoryVersion || json.Unmarshal(review.AfterMemory, &after) != nil ||
		after.Validate() != nil || !after.LastReview.Equal(review.ReviewedAt.Time) || *live != after {
		return session, scheduler.ErrInvalidMemory
	}
	prior, err := priorReviewMemory(review)
	if err != nil {
		return session, err
	}
	if err := appendCorrection(ctx, q, session, cmd, nil); err != nil {
		return session, err
	}
	if prior == nil {
		_, err = q.DeletePracticeMemory(ctx, queries.DeletePracticeMemoryParams{
			VocabularyEntryID: card.VocabularyEntryID, Direction: card.Direction})
	} else {
		_, err = saveReviewMemory(ctx, q, session, card, *prior)
	}
	if err != nil {
		return session, err
	}
	// The next prompt was only projected. Its slot is still in the queue.
	pending := pgtype.Text{String: review.Kind, Valid: true}
	_, err = q.RecordPracticeExposure(ctx, queries.RecordPracticeExposureParams{
		ID: card.ID, PendingKind: pending, LastExposureSequence: checkpoint.PreviousExposure})
	if err != nil {
		return session, err
	}
	return q.RestorePracticeAttempt(ctx, queries.RestorePracticeAttemptParams{
		ID: session.ID, CurrentCardID: card.ID, AttemptKind: pending})
}
