package persistence

import (
	"bytes"
	"context"
	"crypto/sha256"
	"io"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
	"taotale/backend/internal/media"
	"taotale/backend/internal/persistence/queries"
)

type CardItem struct {
	queries.LibraryCardItemsRow
	TopicIDs []pgtype.UUID
}

type LibraryEntry struct {
	Item   *CardItem
	Series *SeriesDetail
}

// The ordered page and all of its projections share one snapshot. Item and
// Series UUIDs have independent namespaces, even when the bytes coincide.
func (s Library) Browse(ctx context.Context, params queries.BrowseLibraryParams) ([]LibraryEntry, int64, error) {
	var entries []LibraryEntry
	var total int64
	err := pgx.BeginTxFunc(ctx, s.Pool, snapshot, func(tx pgx.Tx) error {
		q := queries.New(tx)
		rows, err := q.BrowseLibrary(ctx, params)
		if err != nil {
			return err
		}
		var itemIDs, seriesIDs []pgtype.UUID
		items := make(map[pgtype.UUID]*CardItem)
		series := make(map[pgtype.UUID]*SeriesDetail)
		for _, r := range rows {
			total = r.Total
			switch r.Kind {
			case "item":
				itemIDs = append(itemIDs, r.ID)
				items[r.ID] = &CardItem{TopicIDs: []pgtype.UUID{}}
				entries = append(entries, LibraryEntry{Item: items[r.ID]})
			case "series":
				seriesIDs = append(seriesIDs, r.ID)
				series[r.ID] = &SeriesDetail{}
				entries = append(entries, LibraryEntry{Series: series[r.ID]})
			}
		}
		if len(itemIDs) > 0 {
			cards, err := q.LibraryCardItems(ctx, itemIDs)
			if err != nil {
				return err
			}
			for _, card := range cards {
				items[card.ID].LibraryCardItemsRow = card
			}
			topics, err := q.GetItemTopics(ctx, itemIDs)
			if err != nil {
				return err
			}
			for _, topic := range topics {
				item := items[topic.ItemID]
				item.TopicIDs = append(item.TopicIDs, topic.TopicID)
			}
		}
		if len(seriesIDs) == 0 {
			return nil
		}
		parents, err := q.LibraryCardSeries(ctx, seriesIDs)
		if err != nil {
			return err
		}
		for _, parent := range parents {
			series[parent.ID].LibrarySeries = parent
		}
		return loadSeriesMembers(ctx, q, seriesIDs, series)
	})
	if err != nil {
		return nil, 0, err
	}
	for _, entry := range entries {
		if entry.Series != nil {
			s.verifyDurations(*entry.Series)
		} else if r := entry.Item; !r.PublishedAt.Valid || r.DurationMs.Int64 <= 0 || !s.validRecording(r.StorageKey, r.ByteSize, r.Sha256, r.AssetCreated) {
			r.DurationMs = pgtype.Int8{}
			r.ActiveAudioAssetID = pgtype.UUID{}
		}
	}
	return entries, total, nil
}

// Generation validates the persisted audio before committing the immutable
// asset. Recheck its digest if the file was modified after that verification.
func (s Library) validRecording(key pgtype.Text, size pgtype.Int8, digest []byte, created pgtype.Timestamptz) bool {
	f, err := media.OpenAudio(s.MediaRoot, key.String, size.Int64)
	if err != nil {
		return false
	}
	defer f.Close()
	info, err := f.Stat()
	if err != nil {
		return false
	}
	if !info.ModTime().After(created.Time) {
		return true
	}
	if len(digest) == 0 {
		return false
	}
	hash := sha256.New()
	_, err = io.Copy(hash, f)
	return err == nil && bytes.Equal(digest, hash.Sum(nil))
}
