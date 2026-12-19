package persistence

import (
	"context"
	"log/slog"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
	"taotale/backend/internal/media"
	"taotale/backend/internal/persistence/queries"
)

type SeriesDetail struct {
	queries.LibrarySeries
	Topics   []queries.SeriesTopicDetailsRow
	Chapters []queries.SeriesChapterDetailsRow
}

func (s Library) ListSeries(ctx context.Context, params queries.PageSeriesParams) ([]queries.PageSeriesRow, int64, error) {
	var rows []queries.PageSeriesRow
	var count int64
	err := pgx.BeginTxFunc(ctx, s.Pool, snapshot, func(tx pgx.Tx) error {
		q := queries.New(tx)
		var err error
		count, err = q.CountSeries(ctx, queries.CountSeriesParams{LanguageCode: params.LanguageCode, Pattern: params.Pattern})
		if err != nil {
			return err
		}
		rows, err = q.PageSeries(ctx, params)
		return err
	})
	return rows, count, err
}

func loadSeries(ctx context.Context, q *queries.Queries, result *SeriesDetail) error {
	return loadSeriesMembers(ctx, q, []pgtype.UUID{result.ID}, map[pgtype.UUID]*SeriesDetail{result.ID: result})
}

func loadSeriesMembers(ctx context.Context, q *queries.Queries, ids []pgtype.UUID, series map[pgtype.UUID]*SeriesDetail) error {
	topics, err := q.SeriesTopicDetails(ctx, ids)
	if err != nil {
		return err
	}
	for _, topic := range topics {
		d := series[topic.SeriesID]
		d.Topics = append(d.Topics, topic)
	}
	chapters, err := q.SeriesChapterDetails(ctx, ids)
	if err != nil {
		return err
	}
	for _, chapter := range chapters {
		d := series[chapter.SeriesID]
		d.Chapters = append(d.Chapters, chapter)
	}
	return nil
}

// Check immutable active assets after releasing database locks. A missing
// file invalidates its duration only, never the chapter's publication.
func (s Library) verifyDurations(detail SeriesDetail) {
	for i, r := range detail.Chapters {
		if !r.PublishedAt.Valid || r.DurationMs.Int64 <= 0 || !s.validRecording(r.StorageKey, r.ByteSize, r.Sha256, r.AssetCreated) {
			detail.Chapters[i].DurationMs = pgtype.Int8{}
		}
	}
}

func (s Library) GetSeries(ctx context.Context, id pgtype.UUID) (SeriesDetail, error) {
	var result SeriesDetail
	err := pgx.BeginTxFunc(ctx, s.Pool, snapshot, func(tx pgx.Tx) error {
		q := queries.New(tx)
		var err error
		result.LibrarySeries, err = q.GetLibrarySeries(ctx, id)
		if err != nil {
			return missing(err, ErrSeriesNotFound)
		}
		return loadSeries(ctx, q, &result)
	})
	if err == nil {
		s.verifyDurations(result)
	}
	return result, err
}

func replaceSeriesTopics(ctx context.Context, q *queries.Queries, id pgtype.UUID, topics []pgtype.UUID) error {
	if len(topics) > 0 {
		locked, err := q.LockOwnedTopics(ctx, topics)
		if err != nil {
			return err
		}
		if len(locked) != len(topics) {
			return ErrTopicNotFound
		}
	}
	if err := q.ClearSeriesTopics(ctx, id); err != nil {
		return err
	}
	if len(topics) == 0 {
		return nil
	}
	n, err := q.AddSeriesTopics(ctx, queries.AddSeriesTopicsParams{SeriesID: id, TopicIds: topics})
	if err != nil {
		return err
	}
	if n != int64(len(topics)) {
		return ErrTopicNotFound
	}
	return nil
}

func (s Library) CreateSeries(ctx context.Context, params queries.CreateLibrarySeriesParams, topics []pgtype.UUID) (SeriesDetail, error) {
	var result SeriesDetail
	err := pgx.BeginFunc(ctx, s.Pool, func(tx pgx.Tx) error {
		q := queries.New(tx)
		if err := s.claimCoverWithinLimit(ctx, q, params.CoverImageID, media.MaxCoverBytes); err != nil {
			return err
		}
		rows, err := InsertSeriesRows(ctx, q, []queries.CreateLibrarySeriesParams{params})
		if err != nil {
			return err
		}
		result.LibrarySeries = rows[0]
		if len(topics) > 0 {
			if err := replaceSeriesTopics(ctx, q, result.ID, topics); err != nil {
				return err
			}
		}
		return loadSeries(ctx, q, &result)
	})
	return result, err
}

type SeriesPatch struct {
	Title, Description *pgtype.Text
	CoverImageID       *pgtype.UUID
	TopicIDs           *[]pgtype.UUID
}

func (s Library) UpdateSeries(ctx context.Context, ref SeriesVersion, patch SeriesPatch) (SeriesDetail, error) {
	var result SeriesDetail
	var released string
	err := pgx.BeginFunc(ctx, s.Pool, func(tx pgx.Tx) error {
		q := queries.New(tx)
		parents, err := checkParents(ctx, q, ref)
		if err != nil {
			return err
		}
		r := parents[ref.ID]
		old := r.CoverImageID
		if patch.Title != nil {
			r.Title = patch.Title.String
		}
		if patch.Description != nil {
			r.Description = *patch.Description
		}
		if patch.CoverImageID != nil && *patch.CoverImageID != old {
			r.CoverImageID = *patch.CoverImageID
			// Lock both images in UUID order when two edits swap covers.
			if old.Valid && old.String() < r.CoverImageID.String() {
				if err := q.LockDeletionCover(ctx, queries.LockDeletionCoverParams{OwnerID: r.UserID, ID: old}); err != nil {
					return err
				}
			}
			if err := s.claimCoverWithinLimit(ctx, q, r.CoverImageID, media.MaxCoverBytes); err != nil {
				return err
			}
		}
		result.LibrarySeries, err = q.UpdateSeriesMetadata(ctx, queries.UpdateSeriesMetadataParams{
			ID: r.ID, Title: r.Title, Description: r.Description, CoverImageID: r.CoverImageID,
		})
		if err != nil {
			return err
		}
		if old != r.CoverImageID {
			released, err = deleteUnusedCover(ctx, q, r.UserID, old)
			if err != nil {
				return err
			}
		}
		if patch.TopicIDs != nil {
			if err := replaceSeriesTopics(ctx, q, r.ID, *patch.TopicIDs); err != nil {
				return err
			}
		}
		return loadSeries(ctx, q, &result)
	})
	if err == nil {
		s.releaseSeriesCover(ctx, released)
		s.verifyDurations(result)
	}
	return result, err
}

func (s Library) SetSeriesFavorite(ctx context.Context, id pgtype.UUID, value bool) (bool, error) {
	favorite, err := queries.New(s.Pool).SetSeriesFavorite(ctx, queries.SetSeriesFavoriteParams{ID: id, IsFavorite: value})
	return favorite, missing(err, ErrSeriesNotFound)
}

func (s Library) DeleteSeries(ctx context.Context, ref SeriesVersion) error {
	var released string
	err := pgx.BeginFunc(ctx, s.Pool, func(tx pgx.Tx) error {
		q := queries.New(tx)
		parents, err := checkParents(ctx, q, ref)
		if err != nil {
			return err
		}
		parent := parents[ref.ID]
		items, err := q.LockSeriesItems(ctx, queries.LockSeriesItemsParams{SourceID: ref.ID})
		if err != nil {
			return err
		}
		n, err := q.DetachSeriesItems(ctx, queries.DetachSeriesItemsParams{SeriesID: ref.ID})
		if err != nil {
			return err
		}
		if n != int64(len(items)) {
			return ErrMembership
		}
		n, err = q.DeleteSeries(ctx, ref.ID)
		if err != nil {
			return err
		}
		if n != 1 {
			return ErrSeriesNotFound
		}
		released, err = deleteUnusedCover(ctx, q, parent.UserID, parent.CoverImageID)
		return err
	})
	if err == nil {
		s.releaseSeriesCover(ctx, released)
	}
	return err
}

func (s Library) releaseSeriesCover(ctx context.Context, key string) {
	if err := s.releaseItemMedia(ctx, nil, key); err != nil {
		slog.WarnContext(ctx, "Could not release unused Series cover")
	}
}

type DifficultyRange struct {
	Min string `json:"min"`
	Max string `json:"max"`
}

type SeriesStatistics struct {
	Published, Completed, InProgress, New int
	Percentage                            *float64
	DurationMs                            int64
	DurationIncomplete                    bool
	Difficulty                            *DifficultyRange
	Status                                pgtype.Text
	SuggestedID                           pgtype.UUID
}

// Statistics uses chapter order for continuation and only published members
// for reading progress. Drafts can still contribute an assigned difficulty.
func (d SeriesDetail) Statistics() SeriesStatistics {
	var first, suggested pgtype.UUID
	var duration int64
	var incomplete bool
	var published, completed, fresh int
	levels := []string{"beginner", "intermediate", "advanced"}
	low, high := len(levels), -1
	for _, r := range d.Chapters {
		for i, name := range levels {
			if r.Difficulty.String == name {
				low = min(low, i)
				high = max(high, i)
			}
		}
		if !r.PublishedAt.Valid {
			continue
		}
		published++
		if !first.Valid {
			first = r.ID
		}
		if r.ReadingStatus.String == "completed" {
			completed++
		} else if !suggested.Valid {
			suggested = r.ID
		}
		if r.ReadingStatus.String == "new" {
			fresh++
		}
		if r.DurationMs.Valid {
			duration += r.DurationMs.Int64
		} else {
			incomplete = true
		}
	}
	var difficulty *DifficultyRange
	if high >= 0 {
		difficulty = &DifficultyRange{Min: levels[low], Max: levels[high]}
	}
	var percentage *float64
	var status pgtype.Text
	if published > 0 {
		value := 100 * float64(completed) / float64(published)
		percentage = &value
		status = pgtype.Text{String: "in_progress", Valid: true}
		if completed == published {
			status.String = "completed"
			suggested = first
		} else if fresh == published {
			status.String = "new"
		}
	}
	return SeriesStatistics{Published: published, Completed: completed, InProgress: published - completed - fresh, New: fresh,
		Percentage: percentage, DurationMs: duration, DurationIncomplete: incomplete, Difficulty: difficulty, Status: status, SuggestedID: suggested}
}
