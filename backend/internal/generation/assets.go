package generation

import (
	"context"
	"crypto/sha256"
	"encoding/json"
	"errors"
	"os"

	"github.com/jackc/pgx/v5"
	"taotale/backend/internal/alignment"
	"taotale/backend/internal/fingerprint"
	"taotale/backend/internal/media"
	"taotale/backend/internal/persistence/queries"
	"taotale/backend/internal/tts"
)

func (w *Worker) store(ctx context.Context, job queries.AudioGeneration, id fingerprint.Identity, audio tts.Result) string {
	if len(audio.MP3) == 0 || len(audio.MP3) > alignment.MaxMP3Bytes {
		return "ALIGNMENT_UNRELIABLE"
	}
	stage := "staging/tts-" + job.ID.String() + ".part"
	releaseStage := media.Lease(w.root.Name(), stage)
	defer releaseStage()
	f, err := w.root.OpenFile(stage, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0600)
	if err != nil {
		return string(media.StorageFault(err))
	}
	defer w.root.Remove(stage)
	_, writeErr := f.Write(audio.MP3)
	if err := errors.Join(writeErr, f.Chmod(0400), f.Sync(), f.Close()); err != nil {
		return string(media.StorageFault(err))
	}
	// Validate the persisted bytes, including decoded duration, before making
	// them available under an immutable asset key.
	audio.MP3, err = w.root.ReadFile(stage)
	if err != nil {
		return string(media.StorageFault(err))
	}
	verified, err := alignment.Validate(ctx, id, job.SourceFingerprint, audio)
	if err != nil {
		return "ALIGNMENT_UNRELIABLE"
	}
	segments, err := json.Marshal(verified.Segments)
	if err != nil {
		return string(media.StorageFault(err))
	}
	digest := sha256.Sum256(audio.MP3)
	var releaseAsset func()
	err = pgx.BeginFunc(ctx, w.pool, func(tx pgx.Tx) error {
		q := queries.New(tx)
		assetID, err := q.LockGenerationForAsset(ctx, job.ID)
		if err != nil {
			return err
		}
		key := "audio/" + assetID.String() + ".mp3"
		releaseAsset = media.Lease(w.root.Name(), key)
		// A hard link atomically promotes without replacing an existing asset.
		if err := w.promote(stage, key); err != nil {
			return err
		}
		if err := q.InsertVerifiedAsset(ctx, queries.InsertVerifiedAssetParams{
			AssetID: assetID, GenerationID: job.ID, StorageKey: key, ByteSize: int64(len(audio.MP3)),
			Sha256: digest[:], DurationMs: verified.DurationMS, Segments: segments,
		}); err != nil {
			return err
		}
		return q.FinishGeneration(ctx, queries.FinishGenerationParams{ID: job.ID, AssetID: assetID})
	})
	if releaseAsset != nil {
		releaseAsset()
	}
	// A lost commit response can mean the asset is already visible. Recovery
	// consults the committed references before removing an orphan.
	if err != nil {
		return string(media.StorageFault(err))
	}
	return ""
}

func (w *Worker) promote(stage, key string) error {
	if err := w.root.Link(stage, key); err != nil {
		return err
	}
	dir, err := w.root.Open("audio")
	if err != nil {
		return err
	}
	return errors.Join(dir.Sync(), dir.Close())
}
