package maintenance

import (
	"bytes"
	"context"
	"crypto/sha256"
	"errors"
	"io"
	"os"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"taotale/backend/internal/alignment"
	"taotale/backend/internal/media"
	"taotale/backend/internal/persistence/queries"
)

var ErrWriterActive = errors.New("stop the API before checking media integrity")

type Finding struct{ Kind, ID, Key, Code string }

// Check compares a stable, read-only database snapshot with the quiescent volume.
// The shared leadership lock also prevents a backend from starting recovery mid-check.
func Check(ctx context.Context, pool *pgxpool.Pool, dir string, report func(Finding)) error {
	root, err := os.OpenRoot(dir)
	if err != nil {
		return media.StorageFault(err)
	}
	defer root.Close()
	return pgx.BeginTxFunc(ctx, pool, pgx.TxOptions{IsoLevel: pgx.RepeatableRead, AccessMode: pgx.ReadOnly}, func(tx pgx.Tx) error {
		q := queries.New(tx)
		locked, err := q.LockIntegritySnapshot(ctx)
		if err != nil {
			return err
		}
		if !locked {
			return ErrWriterActive
		}
		page := queries.IntegrityMediaPageParams{BatchSize: batchSize}
		for {
			rows, err := q.IntegrityMediaPage(ctx, page)
			if err != nil {
				return err
			}
			for _, row := range rows {
				if err := ctx.Err(); err != nil {
					return err
				}
				for _, code := range checkAsset(ctx, dir, row) {
					report(Finding{Kind: row.Kind, ID: row.ID.String(), Code: code})
				}
				page.AfterKind, page.AfterID = row.Kind, row.ID
			}
			if len(rows) < batchSize {
				break
			}
		}
		for _, name := range directories {
			if err := checkDirectory(ctx, root, name, q, report); err != nil {
				return err
			}
		}
		return nil
	})
}

func checkAsset(ctx context.Context, dir string, row queries.IntegrityMediaPageRow) []string {
	f, err := media.OpenAsset(dir, row.StorageKey, row.ByteSize)
	if err != nil {
		return []string{string(media.StorageFault(err))}
	}
	defer f.Close()
	digest := sha256.New()
	var mp3 bytes.Buffer
	var dest io.Writer = digest
	if row.Kind == "audio" {
		if row.ByteSize > alignment.MaxMP3Bytes {
			return []string{"MEDIA_INVALID"}
		}
		dest = io.MultiWriter(digest, &mp3)
	}
	if _, err := io.Copy(dest, f); err != nil {
		return []string{string(media.StorageFault(err))}
	}
	var codes []string
	switch {
	case len(row.Sha256) == 0:
		codes = append(codes, "CHECKSUM_UNRECORDED")
	case !bytes.Equal(row.Sha256, digest.Sum(nil)):
		codes = append(codes, "CHECKSUM_MISMATCH")
	}
	if row.Kind == "audio" {
		ms, err := alignment.MeasureDurationMS(ctx, mp3.Bytes())
		switch {
		case err != nil:
			codes = append(codes, "AUDIO_UNDECODABLE")
		case ms != row.DurationMs:
			codes = append(codes, "DURATION_MISMATCH")
		}
	}
	return codes
}

func checkDirectory(ctx context.Context, root *os.Root, name string, q *queries.Queries, report func(Finding)) error {
	var cursor *os.File
	defer func() {
		if cursor != nil {
			cursor.Close()
		}
	}()
	for {
		if err := ctx.Err(); err != nil {
			return err
		}
		keys, end, err := readBatch(root, name, &cursor)
		if err != nil {
			return media.StorageFault(err)
		}
		unused, err := unreferenced(ctx, q, keys)
		if err != nil {
			return err
		}
		for _, key := range unused {
			report(Finding{Key: key, Code: "ORPHAN_FILE"})
		}
		if end {
			return nil
		}
	}
}
