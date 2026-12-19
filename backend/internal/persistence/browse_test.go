package persistence

import (
	"crypto/sha256"
	"os"
	"path/filepath"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgtype"
	"taotale/backend/internal/media"
	"taotale/backend/internal/persistence/queries"
)

func TestSeriesRecordingHealth(t *testing.T) {
	store := Library{MediaRoot: t.TempDir()}
	if err := media.PrepareRoot(store.MediaRoot); err != nil {
		t.Fatal(err)
	}
	file := filepath.Join(store.MediaRoot, "audio", "sample.mp3")
	original := []byte("previously verified content")
	digest := sha256.Sum256(original)
	row := queries.SeriesChapterDetailsRow{
		PublishedAt:   pgtype.Timestamptz{Valid: true},
		AssetCreated:  pgtype.Timestamptz{Time: time.Now().Add(-time.Hour), Valid: true},
		StorageKey:    pgtype.Text{String: "audio/sample.mp3", Valid: true},
		ByteSize:      pgtype.Int8{Int64: int64(len(original)), Valid: true},
		DurationMs:    pgtype.Int8{Int64: 1500, Valid: true},
		ReadingStatus: pgtype.Text{String: "completed", Valid: true},
		Sha256:        digest[:],
	}
	for _, tc := range []struct {
		name    string
		content []byte
		want    int64
	}{
		{"missing", nil, 0}, {"truncated", original[:5], 0},
		{"same length corruption", make([]byte, len(original)), 0}, {"restored", original, 1500},
	} {
		t.Run(tc.name, func(t *testing.T) {
			if tc.content != nil {
				if err := os.WriteFile(file, tc.content, 0600); err != nil {
					t.Fatal(err)
				}
			}
			detail := SeriesDetail{Chapters: []queries.SeriesChapterDetailsRow{row}}
			store.verifyDurations(detail)
			stats := detail.Statistics()
			if stats.Published != 1 || stats.Completed != 1 || stats.DurationMs != tc.want || stats.DurationIncomplete != (tc.want == 0) {
				t.Fatal(stats)
			}
		})
	}
}
