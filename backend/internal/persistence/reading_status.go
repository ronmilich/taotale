package persistence

import (
	"context"
	"errors"

	"github.com/jackc/pgx/v5"
	"taotale/backend/internal/persistence/queries"
)

func (s Library) SetReadingStatus(ctx context.Context, change queries.SetReadingStatusParams) (string, error) {
	q := queries.New(s.Pool)
	status, err := q.SetReadingStatus(ctx, change)
	if errors.Is(err, pgx.ErrNoRows) {
		// A competing revision or status change may have won while UPDATE
		// waited. Read the winner with a fresh statement snapshot.
		status, err = q.GetReadingStatus(ctx, change.ItemID)
	}
	if err != nil {
		return "", missing(err, ErrItemNotFound)
	}
	if !status.Valid {
		return "", ErrUnpublished
	}
	return status.String, nil
}
