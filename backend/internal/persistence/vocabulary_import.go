package persistence

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"slices"
	"strings"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgtype"
	"taotale/backend/internal/persistence/queries"
)

// ImportMetadataToken binds the displayed identity and nullable metadata.
// The tuple consists solely of strings and nullable strings.
func ImportMetadataToken(row queries.VocabularyEntry) string {
	data, _ := json.Marshal([...]any{
		"v1", row.UserID.String(), row.LanguageCode, row.ID.String(), row.NormalizedWordKey,
		row.Word, row.Reading, row.Meaning, row.Note,
	})
	sum := sha256.Sum256(data)
	return hex.EncodeToString(sum[:])
}

type ImportCandidate struct {
	RowID         int
	ExpectedID    pgtype.UUID // Valid only for a reviewed update.
	MetadataToken string
	Content       queries.UpdateVocabularyParams
}

type VocabularyImport struct {
	Language         string
	ReviewedCount    int
	Rows             []ImportCandidate
	Topics           []pgtype.UUID
	AppendToExisting bool
	IntentHash       string
}

type ImportConflict struct {
	RowID         int // -1 for a batch Topic conflict.
	Code, Message string
}

func (e *ImportConflict) Error() string { return e.Message }

func (s Library) ConfirmVocabularyImport(ctx context.Context, key pgtype.UUID, batch VocabularyImport) (queries.VocabularyImportExecution, error) {
	var result queries.VocabularyImportExecution
	// READ COMMITTED takes a fresh snapshot after waiting for a competing key.
	err := pgx.BeginTxFunc(ctx, s.Pool, pgx.TxOptions{IsoLevel: pgx.ReadCommitted}, func(tx pgx.Tx) error {
		q := queries.New(tx)
		if err := q.LockImportKey(ctx, key); err != nil {
			return err
		}
		receipt, err := q.GetImportExecution(ctx, key)
		if err == nil {
			if receipt.IntentHash != batch.IntentHash {
				return ErrKeyReused
			}
			result = receipt
			return nil
		}
		if !errors.Is(err, pgx.ErrNoRows) {
			return err
		}
		session, err := lockVocabularyPractice(ctx, q)
		if err != nil {
			return err
		}
		if _, err := q.LockEnabledImportLanguage(ctx, batch.Language); err != nil {
			return missing(err, ErrUnsupportedLanguage)
		}
		if err := lockVocabularyTopics(ctx, q, batch.Topics); err != nil {
			if errors.Is(err, ErrTopicNotFound) {
				return &ImportConflict{-1, "TOPIC_CONFLICT", "A selected Topic is unavailable. Review the batch again."}
			}
			return err
		}
		existing, err := lockImportVocabulary(ctx, q, batch)
		if err != nil {
			return err
		}
		record := queries.RecordImportExecutionParams{
			LanguageCode: batch.Language, IdempotencyKey: key, IntentHash: batch.IntentHash,
			SkippedCount: int32(batch.ReviewedCount - len(batch.Rows)), CreatedIds: []pgtype.UUID{}, SyncState: "NOT_REQUIRED",
		}
		// Consistent insert order also covers identities that did not exist to lock.
		ordered := slices.Clone(batch.Rows)
		slices.SortFunc(ordered, func(a, b ImportCandidate) int {
			return strings.Compare(a.Content.NormalizedWordKey.String, b.Content.NormalizedWordKey.String)
		})
		var changed []pgtype.UUID
		for _, candidate := range ordered {
			word := existing[candidate.Content.NormalizedWordKey.String]
			if candidate.ExpectedID.Valid {
				if word.ID != candidate.ExpectedID {
					return &ImportConflict{candidate.RowID, "IDENTITY_CONFLICT", "The reviewed word changed or was deleted. Preview again."}
				}
				if ImportMetadataToken(word.VocabularyEntry) != candidate.MetadataToken {
					return &ImportConflict{candidate.RowID, "METADATA_CHANGED", "Vocabulary metadata changed. Preview again."}
				}
				if err := updateImportWord(ctx, q, batch, candidate, word); err != nil {
					return err
				}
				if candidate.Content.SetMeaning && candidate.Content.Meaning != word.Meaning {
					changed = append(changed, word.ID)
				}
				record.UpdatedCount++
			} else {
				conflict := &ImportConflict{candidate.RowID, "IDENTITY_CONFLICT", "This word already exists. Preview again."}
				if word.ID.Valid {
					return conflict
				}
				p := candidate.Content
				row, err := insertVocabularyWithTopics(ctx, q, queries.InsertVocabularyParams{
					LanguageCode: batch.Language, Word: p.Word.String, NormalizedWordKey: p.NormalizedWordKey.String,
					Reading: p.Reading, Meaning: p.Meaning, Note: p.Note, Status: "LEARNING",
				}, batch.Topics)
				var unique *pgconn.PgError
				if errors.As(err, &unique) && unique.Code == "23505" && unique.ConstraintName == "vocabulary_unique_word" {
					return conflict
				}
				if err != nil {
					return err
				}
				record.CreatedIds = append(record.CreatedIds, row.ID)
				record.SyncState = "PENDING"
			}
		}
		if err := invalidatePractice(ctx, q, session, changed, "CONTENT_CHANGED"); err != nil {
			return err
		}
		result, err = q.RecordImportExecution(ctx, record)
		return err
	})
	return result, err
}

func lockImportVocabulary(ctx context.Context, q *queries.Queries, batch VocabularyImport) (map[string]Vocabulary, error) {
	keys := make([]string, len(batch.Rows))
	for i, row := range batch.Rows {
		keys[i] = row.Content.NormalizedWordKey.String
	}
	rows, err := q.LockImportWords(ctx, queries.LockImportWordsParams{LanguageCode: batch.Language, Keys: keys})
	if err != nil {
		return nil, err
	}
	words, err := loadVocabularyTopics(ctx, q, rows)
	if err != nil {
		return nil, err
	}
	existing := make(map[string]Vocabulary, len(words))
	for _, word := range words {
		existing[word.NormalizedWordKey] = word
	}
	return existing, nil
}

const VocabularyTopicLimit = 10

func updateImportWord(ctx context.Context, q *queries.Queries, batch VocabularyImport, candidate ImportCandidate, word Vocabulary) error {
	var missingTopics []pgtype.UUID
	if batch.AppendToExisting {
		for _, id := range batch.Topics {
			if !slices.Contains(word.TopicIDs, id) {
				missingTopics = append(missingTopics, id)
			}
		}
		if len(word.TopicIDs)+len(missingTopics) > VocabularyTopicLimit {
			return &ImportConflict{candidate.RowID, "TOPIC_CONFLICT", "Appending the selected Topics would exceed ten. Review the selection."}
		}
	}
	p := candidate.Content
	if p.SetReading || p.SetMeaning || p.SetNote {
		_, err := q.UpdateVocabulary(ctx, queries.UpdateVocabularyParams{
			ID: word.ID, Reading: p.Reading, SetReading: p.SetReading, Meaning: p.Meaning, SetMeaning: p.SetMeaning,
			Note: p.Note, SetNote: p.SetNote,
		})
		if err != nil {
			return err
		}
	}
	return setVocabularyTopics(ctx, q, word.ID, missingTopics)
}
