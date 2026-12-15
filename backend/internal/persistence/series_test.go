package persistence

import (
	"testing"

	"github.com/jackc/pgx/v5/pgtype"
	"taotale/backend/internal/persistence/queries"
)

func TestSeriesStatistics(t *testing.T) {
	text := func(v string) pgtype.Text { return pgtype.Text{String: v, Valid: v != ""} }
	chapter := func(id byte, level, status string, duration int64) queries.SeriesChapterDetailsRow {
		return queries.SeriesChapterDetailsRow{
			ID: pgtype.UUID{Bytes: [16]byte{id}, Valid: true}, Difficulty: text(level), PublishedAt: pgtype.Timestamptz{Valid: status != ""}, ReadingStatus: text(status),
			DurationMs: pgtype.Int8{Int64: duration, Valid: duration > 0},
		}
	}
	draft := chapter(1, "advanced", "", 9000)
	first := chapter(2, "beginner", "new", 1000)
	second := chapter(3, "", "new", 0)
	detail := SeriesDetail{Chapters: []queries.SeriesChapterDetailsRow{draft}}
	if r := detail.Statistics(); r.Published != 0 || r.Status.Valid || r.Percentage != nil || r.SuggestedID.Valid || r.DurationMs != 0 || r.DurationIncomplete {
		t.Fatal(r)
	}
	detail.Chapters = append(detail.Chapters, first, second)
	if r := detail.Statistics(); r.Status.String != "new" || r.SuggestedID != first.ID || r.New != 2 || r.DurationMs != 1000 || !r.DurationIncomplete || *r.Difficulty != (DifficultyRange{"beginner", "advanced"}) {
		t.Fatal(r)
	}
	detail.Chapters[1].ReadingStatus = text("completed")
	if r := detail.Statistics(); r.Status.String != "in_progress" || r.SuggestedID != second.ID || r.Completed != 1 || r.InProgress != 0 || *r.Percentage != 50 {
		t.Fatal(r)
	}
	detail.Chapters[2].ReadingStatus = text("completed")
	if r := detail.Statistics(); r.Status.String != "completed" || r.SuggestedID != first.ID || *r.Percentage != 100 {
		t.Fatal(r)
	}
}
