package maintenance

import (
	"crypto/sha256"
	"os"
	"path/filepath"
	"slices"
	"testing"

	"taotale/backend/internal/alignment"
	"taotale/backend/internal/media"
	"taotale/backend/internal/persistence/queries"
	"taotale/backend/internal/tts"
)

func TestIntegrityMeasuresPersistedAudio(t *testing.T) {
	ctx, dir := t.Context(), t.TempDir()
	if err := media.PrepareRoot(dir); err != nil {
		t.Fatal(err)
	}
	recording, err := (tts.Mock{}).Synthesize(ctx, tts.Request{Language: "ko-KR", VoiceID: "ko-KR-mock", Source: "가.", Rate: 1})
	if err != nil {
		t.Fatal(err)
	}
	digest := sha256.Sum256(recording.MP3)
	ms, err := alignment.MeasureDurationMS(ctx, recording.MP3)
	if err != nil {
		t.Fatal(err)
	}
	row := queries.IntegrityMediaPageRow{Kind: "audio", StorageKey: "audio/sample.mp3", ByteSize: int64(len(recording.MP3)), DurationMs: ms, Sha256: digest[:]}
	if err := os.WriteFile(filepath.Join(dir, row.StorageKey), recording.MP3, 0600); err != nil {
		t.Fatal(err)
	}
	if got := checkAsset(ctx, dir, row); len(got) != 0 {
		t.Fatal(got)
	}
	row.ByteSize++
	if got := checkAsset(ctx, dir, row); !slices.Equal(got, []string{"SIZE_MISMATCH"}) {
		t.Fatal(got)
	}
	row.ByteSize--
	row.DurationMs++
	if got := checkAsset(ctx, dir, row); !slices.Equal(got, []string{"DURATION_MISMATCH"}) {
		t.Fatal(got)
	}
	if err := os.WriteFile(filepath.Join(dir, row.StorageKey), make([]byte, row.ByteSize), 0600); err != nil {
		t.Fatal(err)
	}
	if got := checkAsset(ctx, dir, row); !slices.Equal(got, []string{"CHECKSUM_MISMATCH", "AUDIO_UNDECODABLE"}) {
		t.Fatal(got)
	}
}
