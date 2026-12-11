package persistence

import (
	"context"
	"errors"
	"log/slog"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
	"taotale/backend/internal/persistence/queries"
	"taotale/backend/internal/vocabmatch"
)

var ErrImportNotFound = errors.New("vocabulary import not found")

const ImportSyncFailureLimit = 3

func (s Library) RetryVocabularyImportSync(ctx context.Context, id pgtype.UUID) (queries.VocabularyImportExecution, error) {
	q := queries.New(s.Pool)
	execution, err := q.RequeueImportSync(ctx, queries.RequeueImportSyncParams{ID: id, FailureLimit: ImportSyncFailureLimit})
	if errors.Is(err, pgx.ErrNoRows) {
		execution, err = q.GetOwnedImportSync(ctx, id)
	}
	return execution, missing(err, ErrImportNotFound)
}

func (s Library) RunVocabularyImportSync(ctx context.Context, logger *slog.Logger) error {
	poll := time.NewTicker(500 * time.Millisecond)
	defer poll.Stop()
	for ctx.Err() == nil {
		step, cancel := context.WithTimeout(ctx, 15*time.Second)
		worked, err := s.advanceVocabularyImportSync(step)
		cancel()
		if worked && err == nil {
			continue
		}
		if err != nil && ctx.Err() == nil {
			logger.WarnContext(ctx, "Vocabulary import worker could not commit progress")
		}
		select {
		case <-ctx.Done():
			return nil
		case <-poll.C:
		}
	}
	return nil
}

// Each transaction owns one item, or completes the import. Session loss rolls
// back that item and releases the worker lock. The next worker can resume
// from the committed cursor even when the last state is PROCESSING.
func (s Library) advanceVocabularyImportSync(ctx context.Context) (bool, error) {
	var worked bool
	err := pgx.BeginFunc(ctx, s.Pool, func(tx pgx.Tx) error {
		q := queries.New(tx)
		locked, err := q.LockImportSyncWorker(ctx)
		if err != nil || !locked {
			return err
		}
		execution, err := q.GetNextImportSync(ctx)
		if errors.Is(err, pgx.ErrNoRows) {
			return nil
		}
		if err != nil {
			return err
		}
		worked = true
		code := "MATCHING_UNSUPPORTED"
		if vocabmatch.Enabled(execution.LanguageCode) {
			// On a statement failure, roll back links and cursor together, then
			// record the failure while the outer transaction still owns the queue.
			err := pgx.BeginFunc(ctx, tx, func(step pgx.Tx) error {
				if _, err := step.Exec(ctx, "SET LOCAL statement_timeout = '5s'"); err != nil {
					return err
				}
				return syncNextImportItem(ctx, queries.New(step), execution)
			})
			if err == nil {
				return nil
			}
			if ctx.Err() != nil {
				return ctx.Err()
			}
			code = "SYNC_FAILED"
		}
		return q.FailImportSync(ctx, queries.FailImportSyncParams{
			ID: execution.ID, ErrorCode: pgtype.Text{String: code, Valid: true},
		})
	})
	return worked, err
}

func syncNextImportItem(ctx context.Context, q *queries.Queries, execution queries.VocabularyImportExecution) error {
	item, err := q.LockNextImportSyncItem(ctx, queries.LockNextImportSyncItemParams{
		UserID: execution.UserID, LanguageCode: execution.LanguageCode,
		ImportedAt: execution.CreatedAt, AfterItemID: execution.SyncAfterItemID,
	})
	if errors.Is(err, pgx.ErrNoRows) {
		return q.CompleteImportSync(ctx, execution.ID)
	}
	if err != nil {
		return err
	}
	ids, err := lockMatchingVocabulary(ctx, q, item, execution.CreatedIds)
	if err != nil {
		return err
	}
	created, err := addAutomaticReferences(ctx, q, item, ids)
	if err != nil {
		return err
	}
	progress := queries.RecordImportSyncProgressParams{
		ID: execution.ID, ItemID: item.ID, CreatedRefs: created,
	}
	if len(ids) > 0 {
		progress.MatchingItems = 1
	}
	return q.RecordImportSyncProgress(ctx, progress)
}
