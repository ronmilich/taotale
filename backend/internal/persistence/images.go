package persistence

import (
	"context"
	"crypto/rand"
	"errors"
	"io"
	"path/filepath"
	"strings"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
	"taotale/backend/internal/media"
	"taotale/backend/internal/persistence/queries"
)

var ErrCoverNotFound = errors.New("cover unavailable")

func (s Library) CreateCover(ctx context.Context, source io.Reader, contentType string) (queries.MediaImage, error) {
	var id pgtype.UUID
	rand.Read(id.Bytes[:])
	id.Bytes[6] = (id.Bytes[6] & 0x0f) | 0x40
	id.Bytes[8] = (id.Bytes[8] & 0x3f) | 0x80
	id.Valid = true
	// Hold the immutable destination from before promotion through the insert.
	key := "images/" + id.String() + "." + strings.TrimPrefix(contentType, "image/")
	if !media.ManagedKey(key) {
		return queries.MediaImage{}, media.ErrInvalidCover
	}
	release := media.Lease(s.MediaRoot, key)
	defer release()
	cover, err := media.SaveCover(ctx, s.MediaRoot, key, source, contentType)
	if err != nil {
		if errors.Is(err, media.ErrCoverTooLarge) || errors.Is(err, media.ErrInvalidCover) || ctx.Err() != nil {
			return queries.MediaImage{}, err
		}
		return queries.MediaImage{}, media.StorageFault(err)
	}
	// An explicit, short transaction makes even a lost COMMIT response safe:
	// the sweeper checks for unresolved writers before trusting its snapshot.
	var record queries.MediaImage
	err = pgx.BeginFunc(ctx, s.Pool, func(tx pgx.Tx) error {
		var err error
		record, err = queries.New(tx).InsertCoverImage(ctx, queries.InsertCoverImageParams{
			ID: id, Sha256: cover.Checksum, StorageKey: key, ContentType: contentType, SizeBytes: cover.Size,
			Width: cover.Width, Height: cover.Height,
		})
		return err
	})
	return record, err
}

func (s Library) Cover(ctx context.Context, id pgtype.UUID) (queries.MediaImage, *media.File, error) {
	record, err := queries.New(s.Pool).GetCoverImage(ctx, id)
	if err != nil {
		return record, nil, missing(err, ErrCoverNotFound)
	}
	file, err := s.openCover(record)
	return record, file, err
}

func (s Library) openCover(record queries.MediaImage) (*media.File, error) {
	dir := filepath.ToSlash(filepath.Dir(record.StorageKey))
	if dir != "images" && dir != "temporary/images" {
		return nil, media.Invalid
	}
	return media.OpenAsset(s.MediaRoot, record.StorageKey, record.SizeBytes)
}

func (s Library) claimCover(ctx context.Context, q *queries.Queries, id pgtype.UUID) error {
	return s.claimCoverWithinLimit(ctx, q, id, 0)
}

func (s Library) claimCoverWithinLimit(ctx context.Context, q *queries.Queries, id pgtype.UUID, maxBytes int64) error {
	if !id.Valid {
		return nil
	}
	record, err := q.ClaimCoverImage(ctx, id)
	if err != nil {
		return missing(err, ErrCoverNotFound)
	}
	if maxBytes > 0 && record.SizeBytes > maxBytes {
		return ErrCoverNotFound
	}
	file, err := s.openCover(record)
	if err != nil {
		return err
	}
	return file.Close()
}
