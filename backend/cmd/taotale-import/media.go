package main

import (
	"archive/tar"
	"compress/gzip"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"image"
	"io"
	"os"
	"slices"
	"strings"

	"github.com/jackc/pgx/v5"
	"taotale/backend/internal/alignment"
	"taotale/backend/internal/fingerprint"
	"taotale/backend/internal/media"
)

type asset struct {
	ID, Key, ContentType string
	Size                 int64
	Width, Height        int
	Duration             int64
	Identity             fingerprint.LegacyIdentity
	Fingerprint          string
	Segments             []byte
}

func sourceAssets(ctx context.Context, tx pgx.Tx) (map[string]asset, error) {
	assets := make(map[string]asset)
	rows, err := tx.Query(ctx, "SELECT id::text, storage_key, content_type, size_bytes, width, height FROM legacy.media_images")
	if err != nil {
		return nil, err
	}
	var a asset
	_, err = pgx.ForEachRow(rows, []any{&a.ID, &a.Key, &a.ContentType, &a.Size, &a.Width, &a.Height}, func() error {
		assets[a.Key] = a
		return nil
	})
	if err != nil {
		return nil, err
	}
	rows, err = tx.Query(ctx, `SELECT a.id::text, a.storage_key, a.content_type, a.size_bytes, a.duration_ms,
		a.segmentation_version, a.speaking_rate, coalesce(g.text,i.text), a.voice_id, a.source_fingerprint, a.segments,
		(i.id IS NULL OR g.id IS NULL OR i.text = g.text)
		FROM legacy.audio_assets a LEFT JOIN legacy.audio_generations g ON g.audio_asset_id = a.id
		LEFT JOIN legacy.library_items i ON i.active_audio_asset_id = a.id`)
	if err != nil {
		return nil, err
	}
	var audio asset
	var pinMatches bool
	_, err = pgx.ForEachRow(rows, []any{&audio.ID, &audio.Key, &audio.ContentType, &audio.Size, &audio.Duration,
		&audio.Identity.SegmentationVersion, &audio.Identity.SpeakingRate, &audio.Identity.Text, &audio.Identity.VoiceID,
		&audio.Fingerprint, &audio.Segments, &pinMatches}, func() error {
		if _, exists := assets[audio.Key]; exists || !pinMatches || audio.ContentType != "audio/mpeg" {
			return fmt.Errorf("conflicting media reference for %s", audio.ID)
		}
		assets[audio.Key] = audio
		return nil
	})
	return assets, err
}

func inspectMedia(ctx context.Context, tx pgx.Tx, files map[string]string) error {
	expected, err := sourceAssets(ctx, tx)
	if err != nil {
		return err
	}
	file, err := os.Open("/backup/media.tgz")
	if err != nil {
		return err
	}
	defer file.Close()
	compressed, err := gzip.NewReader(file)
	if err != nil {
		return err
	}
	defer compressed.Close()
	archive := tar.NewReader(compressed)
	for {
		header, err := archive.Next()
		if errors.Is(err, io.EOF) {
			break
		}
		if err != nil {
			return err
		}
		if header.Typeflag == tar.TypeDir {
			continue // Directory entries are never extracted.
		}
		key := strings.TrimPrefix(header.Name, "./")
		a, found := expected[key]
		if header.Typeflag != tar.TypeReg || !found || !media.ManagedKey(key) ||
			strings.ContainsAny(key, "\\\n\r") || a.Size != header.Size || a.Size <= 0 {
			return errors.New("unrecognized, duplicate or incorrectly sized file in legacy media archive")
		}
		digest := sha256.New()
		reader := io.TeeReader(archive, digest)
		if err := a.validate(ctx, reader); err != nil {
			return fmt.Errorf("media %s: %w", a.ID, err)
		}
		// Image headers consume only a prefix. Hash the complete, original file.
		if _, err := io.Copy(io.Discard, reader); err != nil {
			return err
		}
		sum := digest.Sum(nil)
		if _, err := tx.Exec(ctx, "INSERT INTO import_files VALUES ($1,$2)", key, sum); err != nil {
			return err
		}
		files[key] = hex.EncodeToString(sum)
		delete(expected, key)
	}
	for _, missing := range expected {
		return fmt.Errorf("missing media for %s", missing.ID)
	}
	return nil
}

func (a asset) validate(ctx context.Context, reader io.Reader) error {
	if a.ContentType != "audio/mpeg" {
		config, format, err := image.DecodeConfig(reader)
		if err != nil || "image/"+format != a.ContentType || config.Width != a.Width || config.Height != a.Height {
			return errors.New("image format or dimensions differ from the database")
		}
		return nil
	}
	if a.Size > alignment.MaxMP3Bytes {
		return errors.New("MP3 exceeds decoder limit")
	}
	mp3, err := io.ReadAll(reader)
	if err != nil {
		return err
	}
	var stored []alignment.TimedSegment
	if err := json.Unmarshal(a.Segments, &stored); err != nil {
		return err
	}
	verified, err := alignment.ValidateLegacy(ctx, a.Identity, a.Fingerprint, mp3, stored)
	if err != nil {
		return err
	}
	if a.Duration != verified.DurationMS || !slices.Equal(verified.Segments, stored) {
		return fmt.Errorf("stored duration (%d ms) or timings differ from decoded audio (%d ms)", a.Duration, verified.DurationMS)
	}
	return nil
}
