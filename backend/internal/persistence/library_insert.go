package persistence

import (
	"context"
	"slices"

	"taotale/backend/internal/persistence/queries"
)

// Use the same owner- and language-checked inserts for interactive saves and
// imports. The caller owns the transaction, cover claims and associations.
func InsertDraftRows(ctx context.Context, q *queries.Queries, input []queries.AddItemParams) ([]queries.LibraryItem, error) {
	return insertLibraryRows[queries.LibraryItem](ctx, input, q.AddItem)
}

func InsertSeriesRows(ctx context.Context, q *queries.Queries, input []queries.CreateLibrarySeriesParams) ([]queries.LibrarySeries, error) {
	return insertLibraryRows[queries.LibrarySeries](ctx, input, q.CreateLibrarySeries)
}

// Bound pipeline memory independently of document size. sqlc drains each batch
// in input order, including errors, before the next statement uses the connection.
func insertLibraryRows[R, P any, B interface {
	QueryRow(func(int, R, error))
	Close() error
}](ctx context.Context, input []P, send func(context.Context, []P) B) ([]R, error) {
	rows := make([]R, 0, len(input))
	for chunk := range slices.Chunk(input, 512) {
		batch := send(ctx, chunk)
		var first error
		batch.QueryRow(func(_ int, row R, err error) {
			if first == nil && err != nil {
				first = missing(err, ErrUnsupportedLanguage)
			}
			rows = append(rows, row)
		})
		err := batch.Close()
		if first != nil {
			return nil, first
		}
		if err != nil {
			return nil, err
		}
	}
	return rows, nil
}
