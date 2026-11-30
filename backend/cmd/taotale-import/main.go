// taotale-import is the offline converter run by scripts/import-legacy.py.
package main

import (
	"context"
	_ "embed"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"os"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"taotale/backend/internal/fingerprint"
	"taotale/backend/internal/httpapi"
	"taotale/backend/internal/media"
	"taotale/backend/internal/persistence"
	"taotale/backend/internal/persistence/queries"
	"taotale/backend/internal/segmentation"
)

//go:embed import.sql
var importSQL string

type difficulty struct {
	ID       string `json:"id"`
	Original string `json:"original"`
}

type cover struct {
	ID    string `json:"id"`
	Bytes int64  `json:"bytes"`
}

type report struct {
	AppVersion     string             `json:"appVersion"`
	SchemaRevision int64              `json:"schemaRevision"`
	Segmentation   []segmentation.Key `json:"segmentation"`
	Unsupported    []difficulty       `json:"unsupportedDifficulties"`
	Oversized      []cover            `json:"oversizedCovers"`
	Files          map[string]string  `json:"mediaSha256"`
}

var errReview = errors.New("difficulty mappings required")

func main() {
	stamp := flag.String("verified-at", "", "TAO-01 verification timestamp")
	flag.Parse()
	verified, err := time.Parse(time.RFC3339Nano, *stamp)
	if err == nil {
		err = convert(context.Background(), verified)
	}
	if err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
}

func convert(ctx context.Context, verified time.Time) error {
	var mappings map[string]*string
	if err := json.NewDecoder(os.Stdin).Decode(&mappings); err != nil {
		return fmt.Errorf("read difficulty mappings: %w", err)
	}
	pool, err := pgxpool.New(ctx, "postgres://taotale@127.0.0.1:5432/taotale_legacy_import?sslmode=disable")
	if err != nil {
		return err
	}
	defer pool.Close()
	schema, err := persistence.LoadSchema()
	if err != nil {
		return err
	}
	result := report{Unsupported: []difficulty{}, Oversized: []cover{}, Files: map[string]string{}}
	result.AppVersion, result.SchemaRevision = httpapi.AppVersion, schema.Revision()
	for _, language := range []string{"zh-CN", "ko-KR"} {
		strategy, err := segmentation.Default(language)
		if err != nil {
			return err
		}
		result.Segmentation = append(result.Segmentation, strategy)
	}
	err = schema.PrepareWithCatalog(ctx, pool, func(tx pgx.Tx) error {
		var fresh bool
		if err := tx.QueryRow(ctx, "SELECT NOT EXISTS (SELECT FROM public.users)").Scan(&fresh); err != nil {
			return err
		}
		if !fresh {
			return errors.New("conversion requires a fresh destination")
		}
		if _, err := tx.Exec(ctx, `
			CREATE TEMP TABLE import_difficulties (id uuid PRIMARY KEY, difficulty text);
			CREATE TEMP TABLE import_settings (verified_at timestamptz NOT NULL);
			CREATE TEMP TABLE import_files (storage_key text PRIMARY KEY, sha256 bytea NOT NULL)`); err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, "INSERT INTO import_settings VALUES ($1)", verified); err != nil {
			return err
		}
		rows, err := tx.Query(ctx, `SELECT id::text, difficulty::text FROM legacy.library_items
			WHERE lower(difficulty::text) NOT IN ('beginner','intermediate','advanced') ORDER BY id`)
		if err != nil {
			return err
		}
		result.Unsupported, err = pgx.CollectRows(rows, pgx.RowToStructByPos[difficulty])
		if err != nil {
			return err
		}
		rows, err = tx.Query(ctx, "SELECT id::text, size_bytes FROM legacy.media_images WHERE size_bytes > $1 ORDER BY id", media.MaxCoverBytes)
		if err != nil {
			return err
		}
		result.Oversized, err = pgx.CollectRows(rows, pgx.RowToStructByPos[cover])
		if err != nil {
			return err
		}
		for _, item := range result.Unsupported {
			value, ok := mappings[item.ID]
			if !ok {
				return errReview
			}
			if value != nil && *value != "beginner" && *value != "intermediate" && *value != "advanced" {
				return fmt.Errorf("invalid difficulty mapping for %s", item.ID)
			}
			if _, err := tx.Exec(ctx, "INSERT INTO import_difficulties VALUES ($1::text::uuid, $2)", item.ID, value); err != nil {
				return err
			}
		}
		if len(mappings) != len(result.Unsupported) {
			return errors.New("difficulty mapping contains an unaffected item")
		}
		if err := verifyGenerations(ctx, tx); err != nil {
			return err
		}
		if err := inspectMedia(ctx, tx, result.Files); err != nil {
			return err
		}
		if err := queries.New(tx).SeedLearningLanguages(ctx); err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, importSQL, pgx.QueryExecModeSimpleProtocol); err != nil {
			return err
		}
		q := queries.New(tx)
		owner, err := q.GetLocalOwnerID(ctx)
		if err != nil {
			return err
		}
		if err := q.SeedDefaultTopics(ctx, owner); err != nil {
			return err
		}
		// Give metadata introduced by this conversion a reproducible snapshot time.
		if _, err := tx.Exec(ctx, "UPDATE public.schema_migrations SET applied_at=$1", verified); err != nil {
			return err
		}
		_, err = tx.Exec(ctx, `UPDATE public.topics SET created_at=$1, updated_at=$1
			WHERE NOT EXISTS (SELECT FROM legacy.topic_tags t WHERE t.id=public.topics.id)`, verified)
		return err
	})
	if err != nil && !errors.Is(err, errReview) {
		return err
	}
	if writeErr := json.NewEncoder(os.Stdout).Encode(result); writeErr != nil {
		return writeErr
	}
	return err
}

func verifyGenerations(ctx context.Context, tx pgx.Tx) error {
	rows, err := tx.Query(ctx, "SELECT id::text, segmentation_version, speaking_rate, text, voice_id, source_fingerprint FROM legacy.audio_generations")
	if err != nil {
		return err
	}
	defer rows.Close()
	for rows.Next() {
		var id, sum string
		var identity fingerprint.LegacyIdentity
		if err := rows.Scan(&id, &identity.SegmentationVersion, &identity.SpeakingRate, &identity.Text, &identity.VoiceID, &sum); err != nil {
			return err
		}
		if ok, err := identity.Verify(sum); err != nil || !ok || identity.SegmentationVersion != 1 {
			return fmt.Errorf("legacy generation fingerprint mismatch for %s", id)
		}
	}
	return rows.Err()
}
