package persistence

import (
	"context"
	"errors"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
	"taotale/backend/internal/persistence/queries"
)

var (
	ErrSeriesNotFound = errors.New("series not found")
	ErrMembership     = errors.New("incompatible series membership")
	ErrInvalidSeries  = errors.New("invalid series request")
)

type SeriesVersion struct {
	ID      pgtype.UUID `json:"id"`
	Version int32       `json:"version"`
}

// All writers acquire parents in UUID order before locking any members.
// The append during item creation has no client version and uses lockParents directly.
func lockParents(ctx context.Context, q *queries.Queries, ids ...pgtype.UUID) (map[pgtype.UUID]queries.LibrarySeries, error) {
	parents := make(map[pgtype.UUID]queries.LibrarySeries)
	if len(ids) == 0 {
		return parents, nil
	}
	rows, err := q.LockLibrarySeries(ctx, ids)
	if err != nil {
		return nil, err
	}
	for _, r := range rows {
		parents[r.ID] = r
	}
	for _, id := range ids {
		if _, ok := parents[id]; !ok {
			return nil, ErrSeriesNotFound
		}
	}
	return parents, nil
}

func checkParents(ctx context.Context, q *queries.Queries, refs ...SeriesVersion) (map[pgtype.UUID]queries.LibrarySeries, error) {
	var ids []pgtype.UUID
	for _, ref := range refs {
		if ref.ID.Valid {
			ids = append(ids, ref.ID)
		}
	}
	parents, err := lockParents(ctx, q, ids...)
	if err != nil {
		return nil, err
	}
	for _, ref := range refs {
		if ref.ID.Valid && parents[ref.ID].Version != ref.Version {
			return nil, &VersionConflict{Current: parents[ref.ID].Version}
		}
	}
	return parents, nil
}

func deferPositions(ctx context.Context, tx pgx.Tx) error {
	_, err := tx.Exec(ctx, "SET CONSTRAINTS library_items_series_position_key DEFERRED")
	return err
}

func appendMembers(ctx context.Context, q *queries.Queries, id pgtype.UUID, items []pgtype.UUID) (int32, error) {
	tail, err := q.SeriesTail(ctx, id)
	if err != nil {
		return 0, err
	}
	count, err := q.AssignSeriesItems(ctx, queries.AssignSeriesItemsParams{SeriesID: id, StartAfter: tail, ItemIds: items})
	if err != nil {
		return 0, err
	}
	if count != int64(len(items)) {
		return 0, ErrMembership
	}
	return tail + 1, nil
}

func (s Library) SeriesRequestCount(ctx context.Context, id pgtype.UUID, reorder bool) (int64, error) {
	count, err := queries.New(s.Pool).SeriesRequestCount(ctx, queries.SeriesRequestCountParams{SeriesID: id, Reorder: reorder})
	return count, missing(err, ErrSeriesNotFound)
}

func (s Library) ChangeSeriesOrder(ctx context.Context, parent SeriesVersion, ids []pgtype.UUID, reorder bool) (SeriesVersion, error) {
	if !parent.ID.Valid || (!reorder && len(ids) == 0) {
		return SeriesVersion{}, ErrInvalidSeries
	}
	seen := make(map[pgtype.UUID]bool, len(ids))
	for _, id := range ids {
		if !id.Valid || seen[id] {
			return SeriesVersion{}, ErrInvalidSeries
		}
		seen[id] = true
	}
	err := pgx.BeginFunc(ctx, s.Pool, func(tx pgx.Tx) error {
		q := queries.New(tx)
		parents, err := checkParents(ctx, q, parent)
		if err != nil {
			return err
		}
		selection := queries.LockSeriesItemsParams{ItemIds: ids}
		if reorder {
			selection = queries.LockSeriesItemsParams{SourceID: parent.ID}
		}
		rows, err := q.LockSeriesItems(ctx, selection)
		if err != nil {
			return err
		}
		if len(rows) != len(ids) {
			if reorder {
				return ErrMembership
			}
			return ErrItemNotFound
		}
		changed := int64(0)
		for _, row := range rows {
			if !seen[row.ID] || row.LanguageCode != parents[parent.ID].LanguageCode || row.SeriesID != selection.SourceID {
				return ErrMembership
			}
			if reorder && (row.SeriesPosition.Int32 < 1 || int(row.SeriesPosition.Int32) > len(ids) || ids[row.SeriesPosition.Int32-1] != row.ID) {
				changed++
			}
		}
		if reorder {
			if changed == 0 {
				return nil
			}
			if err := deferPositions(ctx, tx); err != nil {
				return err
			}
			n, err := q.AssignSeriesItems(ctx, queries.AssignSeriesItemsParams{SeriesID: parent.ID, ItemIds: ids})
			if err != nil {
				return err
			}
			if n != changed {
				return ErrMembership
			}
		} else if _, err = appendMembers(ctx, q, parent.ID, ids); err != nil {
			return err
		}
		parent.Version, err = q.AdvanceSeriesVersion(ctx, parent.ID)
		return err
	})
	return parent, err
}

// Include the candidate even if another transaction already moved it. Never
// acquire a newly discovered parent out of order.
func lockSource(ctx context.Context, q *queries.Queries, id, source pgtype.UUID) (queries.LockSeriesItemsRow, error) {
	rows, err := q.LockSeriesItems(ctx, queries.LockSeriesItemsParams{SourceID: source, ItemIds: []pgtype.UUID{id}})
	if err != nil {
		return queries.LockSeriesItemsRow{}, err
	}
	for _, r := range rows {
		if r.ID == id {
			if r.SeriesID != source {
				return r, ErrMembership
			}
			return r, nil
		}
	}
	return queries.LockSeriesItemsRow{}, ErrItemNotFound
}

func compactSeries(ctx context.Context, q *queries.Queries, id pgtype.UUID, position int32) (int32, error) {
	if err := q.CloseSeriesGap(ctx, queries.CloseSeriesGapParams{SeriesID: id, Position: position}); err != nil {
		return 0, err
	}
	return q.AdvanceSeriesVersion(ctx, id)
}

func (s Library) SetItemSeries(ctx context.Context, id pgtype.UUID, src, dst SeriesVersion) ([]SeriesVersion, error) {
	affected := make([]SeriesVersion, 0, 2)
	err := pgx.BeginFunc(ctx, s.Pool, func(tx pgx.Tx) error {
		q := queries.New(tx)
		parents, err := checkParents(ctx, q, src, dst)
		if err != nil {
			return err
		}
		item, err := lockSource(ctx, q, id, src.ID)
		if err != nil {
			return err
		}
		if src.ID == dst.ID {
			if src.ID.Valid {
				affected = append(affected, src)
			}
			return nil
		}
		if err := deferPositions(ctx, tx); err != nil {
			return err
		}
		if dst.ID.Valid {
			if item.LanguageCode != parents[dst.ID].LanguageCode {
				return ErrMembership
			}
			if _, err := appendMembers(ctx, q, dst.ID, []pgtype.UUID{id}); err != nil {
				return err
			}
		} else {
			n, err := q.DetachSeriesItems(ctx, queries.DetachSeriesItemsParams{SeriesID: src.ID, ItemID: id})
			if err != nil {
				return err
			}
			if n != 1 {
				return ErrMembership
			}
		}
		if src.ID.Valid {
			src.Version, err = compactSeries(ctx, q, src.ID, item.SeriesPosition.Int32)
			if err != nil {
				return err
			}
			affected = append(affected, src)
		}
		if dst.ID.Valid {
			dst.Version, err = q.AdvanceSeriesVersion(ctx, dst.ID)
			if err != nil {
				return err
			}
			affected = append(affected, dst)
		}
		return nil
	})
	return affected, err
}
