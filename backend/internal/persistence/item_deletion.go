package persistence

import (
	"context"
	"errors"
	"log/slog"
	"os"
	"slices"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
	"taotale/backend/internal/maintenance"
	"taotale/backend/internal/persistence/queries"
)

func (s Library) DeleteItem(ctx context.Context, id pgtype.UUID, source SeriesVersion) error {
	var audioKeys []string
	var coverKey string
	err := pgx.BeginFunc(ctx, s.Pool, func(tx pgx.Tx) error {
		q := queries.New(tx)
		if source.ID.Valid {
			if _, err := checkParents(ctx, q, source); err != nil {
				return err
			}
			if _, err := lockSource(ctx, q, id, source.ID); err != nil {
				return err
			}
			if err := deferPositions(ctx, tx); err != nil {
				return err
			}
		}
		item, err := q.LockItem(ctx, id)
		if err != nil {
			return missing(err, ErrItemNotFound)
		}
		if item.SeriesID != source.ID {
			return ErrMembership
		}
		assetIDs, err := q.DeleteItemGenerations(ctx, queries.DeleteItemGenerationsParams{UserID: item.UserID, ItemID: id})
		if err != nil {
			return err
		}
		if _, err := q.DeleteItem(ctx, id); err != nil {
			return err
		}
		if source.ID.Valid {
			if _, err := compactSeries(ctx, q, source.ID, item.SeriesPosition.Int32); err != nil {
				return err
			}
		}
		audioKeys, err = deleteUnusedAudio(ctx, q, item.UserID, append(assetIDs, item.ActiveAudioAssetID))
		if err != nil {
			return err
		}
		coverKey, err = deleteUnusedCover(ctx, q, item.UserID, item.CoverImageID)
		return err
	})
	if err != nil {
		return err
	}
	// After commit, the deleted media rows can no longer acquire references.
	// A filesystem failure leaves an orphan for later cleanup.
	if err := s.releaseItemMedia(ctx, audioKeys, coverKey); err != nil {
		slog.WarnContext(ctx, "Could not release deleted item media", "item_id", id.String())
	}
	return nil
}

func deleteUnusedAudio(ctx context.Context, q *queries.Queries, owner pgtype.UUID, ids []pgtype.UUID) ([]string, error) {
	ids = slices.DeleteFunc(ids, func(id pgtype.UUID) bool { return !id.Valid })
	if len(ids) == 0 {
		return nil, nil
	}
	params := queries.LockDeletionAudioParams{UserID: owner, AssetIds: ids}
	if err := q.LockDeletionAudio(ctx, params); err != nil {
		return nil, err
	}
	return q.DeleteUnreferencedAudio(ctx, queries.DeleteUnreferencedAudioParams(params))
}

func (s Library) releaseItemMedia(ctx context.Context, audioKeys []string, coverKey string) error {
	if len(audioKeys) == 0 && coverKey == "" {
		return nil
	}
	root, err := os.OpenRoot(s.MediaRoot)
	if err != nil {
		return err
	}
	defer root.Close()
	if coverKey != "" {
		audioKeys = append(audioKeys, coverKey)
	}
	return maintenance.RemoveUnused(ctx, s.Pool, root, audioKeys)
}

func deleteUnusedCover(ctx context.Context, q *queries.Queries, owner, id pgtype.UUID) (string, error) {
	if !id.Valid {
		return "", nil
	}
	params := queries.LockDeletionCoverParams{OwnerID: owner, ID: id}
	if err := q.LockDeletionCover(ctx, params); err != nil {
		return "", err
	}
	key, err := q.DeleteUnreferencedCover(ctx, queries.DeleteUnreferencedCoverParams(params))
	if errors.Is(err, pgx.ErrNoRows) {
		return "", nil
	}
	return key, err
}
