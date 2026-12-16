// Package contentimport commits a validated Library document and its receipt together.
package contentimport

import (
	"context"
	"crypto/sha256"
	"fmt"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
	"taotale/backend/internal/persistence"
	"taotale/backend/internal/persistence/queries"
)

type Batch struct {
	Items  []Item
	Series []Series
	Topics map[string]string // folded key to first display spelling
}

type Item struct {
	Params    queries.AddItemParams
	TopicKeys []string
}

type Series struct {
	Params    queries.CreateLibrarySeriesParams
	TopicKeys []string
	Items     []Item
}

type Result struct {
	Standalone int32 `json:"standaloneItemsCreated"`
	Series     int32 `json:"seriesCreated"`
	Chapters   int32 `json:"chaptersCreated"`
	Topics     int32 `json:"topicsCreated"`
}

func (b Batch) Save(ctx context.Context, store *persistence.Library, key pgtype.UUID, body []byte, colors persistence.TopicPalette) (Result, error) {
	hash := fmt.Sprintf("%x", sha256.Sum256(body))
	var result Result
	err := pgx.BeginFunc(ctx, store.Pool, func(tx pgx.Tx) error {
		q := queries.New(tx)
		// The same lock is taken by ordinary Topic writes and key reservations.
		// A waiting request reads the winning receipt in a fresh statement snapshot.
		owner, err := q.LockOwner(ctx)
		if err != nil {
			return err
		}
		receipt, err := persistence.OperationReceipt(ctx, q, owner, key, "import_library", hash)
		if err != nil {
			return err
		}
		if receipt.Operation != "" {
			result = Result{
				Standalone: receipt.StandaloneItemsCreated.Int32, Series: receipt.SeriesCreated.Int32,
				Chapters: receipt.ChaptersCreated.Int32, Topics: receipt.TopicsCreated.Int32,
			}
			return nil
		}
		if len(b.Series) == 0 && len(b.Items) == 0 {
			return nil
		}
		if err := b.checkLanguages(ctx, q); err != nil {
			return err
		}
		topics, created, err := b.resolveTopics(ctx, q, owner, colors)
		if err != nil {
			return err
		}
		chapters, err := b.insert(ctx, q, owner, topics)
		if err != nil {
			return err
		}
		result = Result{Standalone: int32(len(b.Items)), Series: int32(len(b.Series)), Chapters: chapters, Topics: created}
		return q.SaveLibraryImportReceipt(ctx, queries.SaveLibraryImportReceiptParams{
			UserID: owner, Key: key, RequestHash: hash, StandaloneItemsCreated: result.Standalone,
			SeriesCreated: result.Series, ChaptersCreated: result.Chapters, TopicsCreated: result.Topics,
		})
	})
	if err != nil {
		return Result{}, err
	}
	return result, nil
}

type DisabledLanguage struct{ Path string }

func (e *DisabledLanguage) Error() string { return "Choose an enabled learning language." }

func (b Batch) checkLanguages(ctx context.Context, q *queries.Queries) error {
	languages, err := q.ListEnabledLanguages(ctx)
	if err != nil {
		return err
	}
	enabled := make(map[string]bool)
	for _, l := range languages {
		enabled[l.Code] = true
	}
	for i, item := range b.Items {
		if !enabled[item.Params.LanguageCode] {
			return &DisabledLanguage{fmt.Sprintf("items[%d].languageCode", i)}
		}
	}
	for i, parent := range b.Series {
		if !enabled[parent.Params.LanguageCode] {
			return &DisabledLanguage{fmt.Sprintf("series[%d].languageCode", i)}
		}
	}
	return nil
}

func (b Batch) resolveTopics(ctx context.Context, q *queries.Queries, owner pgtype.UUID, colors persistence.TopicPalette) (map[string]pgtype.UUID, int32, error) {
	if len(b.Topics) == 0 {
		return nil, 0, nil
	}
	params := queries.ResolveImportTopicsParams{
		UserID: owner, LightBackground: colors.LightBackground, LightText: colors.LightText,
		DarkBackground: colors.DarkBackground, DarkText: colors.DarkText,
	}
	for key, name := range b.Topics {
		params.Keys = append(params.Keys, key)
		params.Names = append(params.Names, name)
	}
	rows, err := q.ResolveImportTopics(ctx, params)
	if err != nil {
		return nil, 0, err
	}
	ids := make(map[string]pgtype.UUID, len(rows))
	var created int32
	for _, row := range rows {
		ids[row.NameKey] = row.ID
		if row.Created {
			created++
		}
	}
	if len(ids) != len(b.Topics) {
		return nil, 0, persistence.ErrTopicNotFound
	}
	return ids, created, nil
}

// Flatten only for the inserts. Each returned ID corresponds to the same
// input index, so repeated titles and identical text never affect membership.
func (b Batch) insert(ctx context.Context, q *queries.Queries, owner pgtype.UUID, topics map[string]pgtype.UUID) (int32, error) {
	parents := make([]queries.CreateLibrarySeriesParams, len(b.Series))
	chapters := 0
	for i, s := range b.Series {
		parents[i] = s.Params
		chapters += len(s.Items)
	}
	series, err := persistence.InsertSeriesRows(ctx, q, parents)
	if err != nil {
		return 0, err
	}
	drafts := make([]queries.AddItemParams, 0, len(b.Items)+chapters)
	keys := make([][]string, 0, cap(drafts))
	for _, item := range b.Items {
		drafts = append(drafts, item.Params)
		keys = append(keys, item.TopicKeys)
	}
	seriesLinks := queries.AddImportedSeriesTopicsParams{UserID: owner}
	for i, parent := range series {
		for _, key := range b.Series[i].TopicKeys {
			seriesLinks.SeriesIds = append(seriesLinks.SeriesIds, parent.ID)
			seriesLinks.TopicIds = append(seriesLinks.TopicIds, topics[key])
		}
		for j, chapter := range b.Series[i].Items {
			chapter.Params.SeriesID = parent.ID
			chapter.Params.SeriesPosition = pgtype.Int4{Int32: int32(j + 1), Valid: true}
			drafts = append(drafts, chapter.Params)
			keys = append(keys, chapter.TopicKeys)
		}
	}
	rows, err := persistence.InsertDraftRows(ctx, q, drafts)
	if err != nil {
		return 0, err
	}
	itemLinks := queries.AddImportedItemTopicsParams{UserID: owner}
	for i, topicKeys := range keys {
		for _, key := range topicKeys {
			itemLinks.ItemIds = append(itemLinks.ItemIds, rows[i].ID)
			itemLinks.TopicIds = append(itemLinks.TopicIds, topics[key])
		}
	}
	if count, err := q.AddImportedSeriesTopics(ctx, seriesLinks); err != nil {
		return 0, err
	} else if count != int64(len(seriesLinks.TopicIds)) {
		return 0, persistence.ErrTopicNotFound
	}
	if count, err := q.AddImportedItemTopics(ctx, itemLinks); err != nil {
		return 0, err
	} else if count != int64(len(itemLinks.TopicIds)) {
		return 0, persistence.ErrTopicNotFound
	}
	return int32(chapters), nil
}
