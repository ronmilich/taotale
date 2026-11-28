package generation

import (
	"bytes"
	"crypto/sha256"
	"errors"
	"fmt"
	"image"
	"image/png"
	"os"
	"path/filepath"
	"testing"

	"github.com/jackc/pgx/v5/pgtype"
	"taotale/backend/internal/maintenance"
	"taotale/backend/internal/media"
	"taotale/backend/internal/persistence"
	"taotale/backend/internal/persistence/queries"
	"taotale/backend/internal/tts"
)

func TestMediaMaintenancePostgres(t *testing.T) {
	pool, ctx, dir := testPool(t), t.Context(), t.TempDir()
	if err := media.PrepareRoot(dir); err != nil {
		t.Fatal(err)
	}
	provider := tts.Mock{}
	lib := persistence.Library{Pool: pool, Voices: provider, MediaRoot: dir, Limits: persistence.GenerationLimits{Active: 2, Hourly: 1000}}
	w, err := Open(ctx, pool, dir, provider)
	if err != nil {
		t.Fatal(err)
	}
	closed := false
	defer func() {
		if !closed {
			w.Close()
		}
	}()
	if err := maintenance.Check(ctx, pool, dir, func(maintenance.Finding) {}); err == nil {
		t.Fatal("integrity check raced the writer")
	}

	exec := func(sql string, args ...any) {
		t.Helper()
		if _, err := pool.Exec(ctx, sql, args...); err != nil {
			t.Fatal(err)
		}
	}
	item, err := lib.CreateItem(ctx, queries.AddItemParams{LanguageCode: "zh-CN", SourceText: "你好。", Title: pgtype.Text{String: "Fixture", Valid: true}}, nil, pgtype.UUID{})
	if err != nil {
		t.Fatal(err)
	}
	var seq byte
	key := func() pgtype.UUID { seq++; return pgtype.UUID{Bytes: [16]byte{0x43, 15: seq}, Valid: true} }
	type output struct {
		job, asset pgtype.UUID
		path       string
		size       int64
	}
	finish := func(id pgtype.UUID, err error) output {
		t.Helper()
		if err != nil {
			t.Fatal(err)
		}
		job, err := queries.New(pool).ClaimGeneration(ctx)
		if err != nil || job.ID != id {
			t.Fatal("claim", err, job.ID)
		}
		if err := w.process(ctx, job); err != nil {
			t.Fatal(err)
		}
		out := output{job: id}
		var digest []byte
		err = pool.QueryRow(ctx, "SELECT a.id,a.storage_key,a.byte_size,a.sha256 FROM audio_assets a JOIN audio_generations g ON g.audio_asset_id=a.id WHERE g.id=$1", id).Scan(&out.asset, &out.path, &out.size, &digest)
		if err != nil {
			t.Fatal(err)
		}
		data, err := os.ReadFile(filepath.Join(dir, out.path))
		sum := sha256.Sum256(data)
		if err != nil || !bytes.Equal(sum[:], digest) {
			t.Fatal("incorrect stored MP3 digest", err)
		}
		return out
	}
	pass := func() {
		t.Helper()
		if err := w.cleaner.Pass(ctx); err != nil {
			t.Fatal(err)
		}
	}
	exists := func(key string, want bool) {
		t.Helper()
		_, err := os.Stat(filepath.Join(dir, key))
		if (want && err != nil) || (!want && !errors.Is(err, os.ErrNotExist)) {
			t.Fatalf("%s present=%t: %v", key, want, err)
		}
	}

	old := finish(lib.AdmitGeneration(ctx, item.ID, key(), nil))
	stream, _, err := lib.OpenItemAudio(ctx, item.ID, old.asset)
	if err != nil {
		t.Fatal(err)
	}
	defer stream.Close()
	latest := finish(lib.AdmitGeneration(ctx, item.ID, key(), nil))
	// An outdated candidate is still the newest output for this draft.
	exec("UPDATE library_items SET source_text='different' WHERE id=$1", item.ID)
	pass()
	exists(old.path, true)
	exists(latest.path, true)
	var released bool
	if err := pool.QueryRow(ctx, "SELECT status='READY' AND audio_asset_id IS NULL FROM audio_generations WHERE id=$1", old.job).Scan(&released); err != nil || !released {
		t.Fatal("missing historical audit", err)
	}
	stream.Close()
	pass()
	exists(old.path, false)
	exec("UPDATE library_items SET source_text='你好。' WHERE id=$1", item.ID)
	if err := lib.PublishDraft(ctx, item.ID, item.Version, latest.asset); err != nil {
		t.Fatal(err)
	}
	rev, _, err := lib.StartRevision(ctx, item.ID)
	if err != nil {
		t.Fatal(err)
	}
	revision := finish(lib.AdmitRevisionGeneration(ctx, item.ID, rev.ID, key(), rev.Version))
	// Simulate distinct published and base pins to exercise both retention predicates.
	exec("UPDATE library_items SET active_audio_asset_id=$2 WHERE id=$1", item.ID, revision.asset)
	current := finish(lib.AdmitRevisionGeneration(ctx, item.ID, rev.ID, key(), rev.Version))
	request := tts.Request{Language: "zh-CN", VoiceID: "zh-CN-mock", Source: "你好。", Rate: 1}
	preview := finish(lib.AdmitPreview(ctx, key(), request))
	expired := finish(lib.AdmitPreview(ctx, key(), request))
	playing, _, err := lib.OpenPreviewAudio(ctx, expired.job)
	if err != nil {
		t.Fatal(err)
	}
	defer playing.Close()
	exec("UPDATE audio_generations SET expires_at=now() WHERE id=$1", expired.job)

	var img bytes.Buffer
	if err := png.Encode(&img, image.NewRGBA(image.Rect(0, 0, 1, 1))); err != nil {
		t.Fatal(err)
	}
	upload := func() queries.MediaImage {
		t.Helper()
		m, err := lib.CreateCover(ctx, bytes.NewReader(img.Bytes()), "image/png")
		if err != nil {
			t.Fatal(err)
		}
		return m
	}
	attached, temporary, stale := upload(), upload(), upload()
	exec("UPDATE library_items SET cover_image_id=$2 WHERE id=$1", item.ID, attached.ID)
	exec("UPDATE media_images SET expires_at=now() WHERE id IN ($1,$2)", attached.ID, stale.ID)
	// PostgreSQL can still be committing an insert after its caller loses the
	// connection. A fresh lookup alone cannot see that uncommitted reference.
	const committing = "images/committing.png"
	if err := os.WriteFile(filepath.Join(dir, committing), img.Bytes(), 0600); err != nil {
		t.Fatal(err)
	}
	tx, err := pool.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer tx.Rollback(ctx)
	if _, err := tx.Exec(ctx, "UPDATE media_images SET storage_key=$2 WHERE id=$1", temporary.ID, committing); err != nil {
		t.Fatal(err)
	}
	if err := maintenance.RemoveUnused(ctx, pool, w.root, []string{committing}); err != nil {
		t.Fatal(err)
	}
	exists(committing, true)
	if err := tx.Rollback(ctx); err != nil {
		t.Fatal(err)
	}
	// More than one directory page, including files awaiting their first DB reference.
	const staging = "staging/upload-in-progress"
	release := media.Lease(dir, staging)
	defer release()
	if err := os.WriteFile(filepath.Join(dir, staging), nil, 0600); err != nil {
		t.Fatal(err)
	}
	for i := range 150 {
		if err := os.WriteFile(filepath.Join(dir, "temporary", "audio", fmt.Sprintf("orphan-%03d", i)), nil, 0600); err != nil {
			t.Fatal(err)
		}
	}
	pass()
	files, err := os.ReadDir(filepath.Join(dir, "temporary", "audio"))
	if err != nil || len(files) != 150-64 {
		t.Fatal("directory work was not bounded", len(files), err)
	}
	for _, p := range []string{latest.path, revision.path, current.path, preview.path, expired.path, attached.StorageKey, temporary.StorageKey, staging} {
		exists(p, true)
	}
	exists(stale.StorageKey, false)
	playing.Close()
	release()
	for range 4 {
		pass()
	}
	exists(expired.path, false)
	exists(staging, false)
	files, err = os.ReadDir(filepath.Join(dir, "temporary", "audio"))
	if err != nil || len(files) != 0 {
		t.Fatal("directory cursor did not finish", len(files), err)
	}
	for _, p := range []string{latest.path, revision.path, current.path, preview.path, attached.StorageKey, temporary.StorageKey} {
		exists(p, true)
	}

	w.Close()
	closed = true
	// Existing fixtures from preceding suites can use other disposable media roots.
	// Check findings for this test's assets and make sure repeated checks cannot repair them.
	if err := os.Remove(filepath.Join(dir, latest.path)); err != nil {
		t.Fatal(err)
	}
	bad := bytes.Clone(img.Bytes())
	bad[len(bad)-1] ^= 1
	if err := os.WriteFile(filepath.Join(dir, temporary.StorageKey), bad, 0600); err != nil {
		t.Fatal(err)
	}
	exec("UPDATE media_images SET sha256=NULL WHERE id=$1", attached.ID)
	orphan := "images/integrity-orphan.png"
	if err := os.WriteFile(filepath.Join(dir, orphan), nil, 0600); err != nil {
		t.Fatal(err)
	}
	for range 2 {
		found := map[string]string{}
		err := maintenance.Check(ctx, pool, dir, func(f maintenance.Finding) { found[f.ID+f.Key] = f.Code })
		if err != nil {
			t.Fatal(err)
		}
		for id, want := range map[string]string{latest.asset.String(): "MEDIA_MISSING", temporary.ID.String(): "CHECKSUM_MISMATCH", attached.ID.String(): "CHECKSUM_UNRECORDED", orphan: "ORPHAN_FILE", current.asset.String(): "", revision.asset.String(): "", preview.asset.String(): ""} {
			if found[id] != want {
				t.Errorf("%s: got %q, want %q", id, found[id], want)
			}
		}
	}
}
