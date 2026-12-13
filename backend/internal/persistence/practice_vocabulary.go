package persistence

import (
	"context"
	"errors"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
	"taotale/backend/internal/persistence/queries"
)

// Take the same owner and session locks as Rate and Undo, before locking
// vocabulary. Admission closes the preceding Undo window under the owner lock.
func lockVocabularyPractice(ctx context.Context, q *queries.Queries) (queries.PracticeSession, error) {
	owner, err := q.LockOwner(ctx)
	if err != nil {
		return queries.PracticeSession{}, err
	}
	session, err := q.LockMutablePractice(ctx, owner)
	if errors.Is(err, pgx.ErrNoRows) {
		return queries.PracticeSession{}, nil
	}
	return session, err
}

// Apply the whole batch before dispatching, so an intermediate prompt can
// never point to another invalidated card. No confirmed review is rewritten.
func invalidatePractice(ctx context.Context, q *queries.Queries, session queries.PracticeSession, ids []pgtype.UUID, reason string) error {
	if !session.ID.Valid || len(ids) == 0 {
		return nil
	}
	change, err := q.ExcludePracticeVocabulary(ctx, queries.ExcludePracticeVocabularyParams{
		SessionID: session.ID, CurrentCardID: session.CurrentCardID, UndoAttemptID: session.UndoAttemptID,
		EntryIds: ids, Reason: pgtype.Text{String: reason, Valid: true},
	})
	if err != nil || !change.Changed && !change.CloseUndo {
		return err
	}
	update := queries.AdvancePracticeSessionParams{ID: session.ID, Status: session.Status, NextSequence: session.NextSequence, EndedAt: session.EndedAt}
	if !change.CloseUndo {
		update.UndoAttemptID, update.UndoCheckpoint = session.UndoAttemptID, session.UndoCheckpoint
	}
	if change.ReplaceCurrent {
		_, err = dispatchPractice(ctx, q, session, update, pgtype.Timestamptz{Time: time.Now().UTC(), Valid: true})
	} else {
		update.CurrentCardID, update.CurrentAttemptID = session.CurrentCardID, session.CurrentAttemptID
		update.Phase, update.AttemptKind = session.Phase, session.AttemptKind
		_, err = q.AdvancePracticeSession(ctx, update)
	}
	return err
}
