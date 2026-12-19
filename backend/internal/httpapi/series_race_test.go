package httpapi

import (
	"context"
	"encoding/json"
	"errors"
	"log/slog"
	"net/http/httptest"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgtype"
	"taotale/backend/internal/persistence"
	"taotale/backend/internal/persistence/queries"
	"taotale/backend/internal/tts"
)

func TestSeriesTransactionsPostgres(t *testing.T) {
	pool, _ := libraryTestDatabase(t)
	store := persistence.Library{Pool: pool}
	ctx, cancel := context.WithTimeout(t.Context(), 30*time.Second)
	defer cancel()
	label := fixtureUUID()
	exec := func(sql string, args ...any) {
		t.Helper()
		if _, err := pool.Exec(ctx, sql, args...); err != nil {
			t.Fatal(err)
		}
	}
	defer exec("DELETE FROM library_series WHERE title=$1", label)
	defer exec("DELETE FROM library_items WHERE title=$1", label)
	parent := func() persistence.SeriesVersion {
		t.Helper()
		r, err := store.CreateSeries(ctx, queries.CreateLibrarySeriesParams{Title: label, LanguageCode: "zh-CN"}, nil)
		if err != nil {
			t.Fatal(err)
		}
		return persistence.SeriesVersion{ID: r.ID, Version: 1}
	}
	input := persistence.NewItem{Item: queries.AddItemParams{LanguageCode: "zh-CN", Title: pgtype.Text{String: label, Valid: true}}}
	item := func() pgtype.UUID {
		t.Helper()
		r, err := store.CreateDraft(ctx, input)
		if err != nil {
			t.Fatal(err)
		}
		return r.ID
	}
	a, b := parent(), parent()
	x, y, z, w := item(), item(), item(), item()
	change := func(ref persistence.SeriesVersion, reorder bool, ids ...pgtype.UUID) error {
		_, err := store.ChangeSeriesOrder(ctx, ref, ids, reorder)
		return err
	}
	move := func(id pgtype.UUID, src, dst persistence.SeriesVersion) error {
		_, err := store.SetItemSeries(ctx, id, src, dst)
		return err
	}
	check := func(ref persistence.SeriesVersion, ids ...pgtype.UUID) {
		t.Helper()
		r, err := store.GetSeries(ctx, ref.ID)
		if err != nil || r.Version != ref.Version || len(r.Chapters) != len(ids) {
			t.Fatal(err, r.Version, r.Chapters)
		}
		for i, id := range ids {
			if r.Chapters[i].ID != id || r.Chapters[i].SeriesPosition.Int32 != int32(i+1) {
				t.Fatal(r.Chapters)
			}
		}
	}
	if err := change(a, false, x, y); err != nil {
		t.Fatal(err)
	}
	a.Version++
	if err := change(b, false, z); err != nil {
		t.Fatal(err)
	}
	b.Version++
	// Force a failure after membership writes, including the first parent's
	// version increment on a cross-Series move and detach-all before deletion.
	exec(`CREATE FUNCTION fail_series_write() RETURNS trigger LANGUAGE plpgsql AS $$
 BEGIN RAISE EXCEPTION 'injected series failure'; END $$;
 CREATE TRIGGER fail_series_write BEFORE UPDATE OR DELETE ON library_series
 FOR EACH ROW WHEN (OLD.title='` + label + `') EXECUTE FUNCTION fail_series_write()`)
	drop := "DROP TRIGGER IF EXISTS fail_series_write ON library_series; DROP FUNCTION IF EXISTS fail_series_write()"
	defer exec(drop)
	rejected := func(err error) {
		t.Helper()
		if err == nil || !strings.Contains(err.Error(), "injected series failure") {
			t.Fatal(err)
		}
		check(a, x, y)
		check(b, z)
	}
	rejected(change(a, false, w))
	rejected(change(a, true, y, x))
	rejected(move(x, a, persistence.SeriesVersion{}))
	rejected(store.DeleteItem(ctx, x, a))
	rejected(store.DeleteSeries(ctx, a))
	draft := input
	draft.SeriesID = a.ID
	_, err := store.CreateDraft(ctx, draft)
	rejected(err)
	exec(drop)
	exec(`CREATE FUNCTION fail_series_write() RETURNS trigger LANGUAGE plpgsql AS $$
 BEGIN RAISE EXCEPTION 'injected series failure'; END $$;
 CREATE TRIGGER fail_series_write BEFORE UPDATE ON library_series
 FOR EACH ROW WHEN (OLD.id='` + b.ID.String() + `') EXECUTE FUNCTION fail_series_write()`)
	rejected(move(x, a, b))
	exec(drop)
	// A save waiting on an uncommitted parent deletion must never fall
	// back to creating a standalone draft.
	gone := parent()
	tx, err := pool.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer tx.Rollback(ctx)
	if _, err := tx.Exec(ctx, "DELETE FROM library_series WHERE id=$1", gone.ID); err != nil {
		t.Fatal(err)
	}
	draft.SeriesID = gone.ID
	saved := make(chan error, 1)
	go func() { _, err := store.CreateDraft(ctx, draft); saved <- err }()
	for {
		var waiting bool
		if err := tx.QueryRow(ctx, "SELECT EXISTS (SELECT FROM pg_locks WHERE NOT granted AND pg_backend_pid() = ANY(pg_blocking_pids(pid)))").Scan(&waiting); err != nil {
			t.Fatal(err)
		}
		if waiting {
			break
		}
		select {
		case err := <-saved:
			t.Fatalf("save did not wait for parent: %v", err)
		case <-time.After(5 * time.Millisecond):
		}
	}
	if err := tx.Commit(ctx); err != nil {
		t.Fatal(err)
	}
	if err := <-saved; !errors.Is(err, persistence.ErrSeriesNotFound) {
		t.Fatal(err)
	}
	var count int
	if err := pool.QueryRow(ctx, "SELECT count(*) FROM library_items WHERE title=$1", label).Scan(&count); err != nil || count != 4 {
		t.Fatal(count, err)
	}

	// Every command in a pair uses the same snapshot. Only one can commit.
	race := func(left, right func() error) bool {
		t.Helper()
		start := make(chan struct{})
		done := make(chan error, 1)
		go func() { <-start; done <- left() }()
		close(start)
		second := right()
		first := <-done
		var stale *persistence.VersionConflict
		if (first == nil) == (second == nil) || !errors.As(errors.Join(first, second), &stale) {
			t.Fatalf("race: %v / %v", first, second)
		}
		return first == nil
	}
	if race(func() error { return move(x, a, b) }, func() error { return move(z, b, a) }) {
		a.Version++
		b.Version++
		check(a, y)
		check(b, z, x)
		if err := move(x, b, a); err != nil {
			t.Fatal(err)
		}
		x, y = y, x
	} else {
		a.Version++
		b.Version++
		check(a, x, y, z)
		check(b)
		if err := move(z, a, b); err != nil {
			t.Fatal(err)
		}
	}
	a.Version++
	b.Version++
	check(a, x, y)
	check(b, z)
	if race(func() error { return change(a, false, w) }, func() error { return change(a, true, y, x) }) {
		a.Version++
		check(a, x, y, w)
		if err := move(w, a, persistence.SeriesVersion{}); err != nil {
			t.Fatal(err)
		}
		a.Version++
	} else {
		a.Version++
		x, y = y, x
	}
	check(a, x, y)
	// An append must neither resurrect a detached/deleted member nor leave
	// a gap when both writers start from the same parent version.
	for _, deleting := range []bool{false, true} {
		ref := parent()
		first, last, extra := item(), item(), item()
		if err := change(ref, false, first, last); err != nil {
			t.Fatal(err)
		}
		ref.Version++
		appended := race(func() error { return change(ref, false, extra) }, func() error {
			if deleting {
				return store.DeleteItem(ctx, first, ref)
			}
			return move(first, ref, persistence.SeriesVersion{})
		})
		ref.Version++
		if appended {
			check(ref, first, last, extra)
		} else {
			check(ref, last)
		}
	}
	if race(func() error { return store.DeleteItem(ctx, x, a) }, func() error { return change(a, true, y, x) }) {
		a.Version++
		check(a, y)
	} else {
		a.Version++
		check(a, y, x)
	}
	// Contention across distinct parents must not steal a standalone item.
	done := make(chan error, 1)
	go func() { done <- change(a, false, w) }()
	second := change(b, false, w)
	first := <-done
	if (first == nil) == (second == nil) || !errors.Is(errors.Join(first, second), persistence.ErrMembership) {
		t.Fatal(first, second)
	}
}

func TestSeriesLargeOrderPostgres(t *testing.T) {
	pool, _ := libraryTestDatabase(t)
	ctx := t.Context()
	label := fixtureUUID()
	exec := func(sql string) {
		t.Helper()
		if _, err := pool.Exec(ctx, sql, label); err != nil {
			t.Fatal(err)
		}
	}
	exec("INSERT INTO library_series (user_id,language_code,title) SELECT id,'ko-KR',$1 FROM users WHERE singleton")
	defer exec("DELETE FROM library_series WHERE title=$1")
	exec("INSERT INTO library_items (user_id,language_code,title) SELECT id,'ko-KR',$1 FROM users CROSS JOIN generate_series(1,2700) WHERE singleton")
	defer exec("DELETE FROM library_items WHERE title=$1")
	var parent string
	var ids []string
	if err := pool.QueryRow(ctx, "SELECT (SELECT id::text FROM library_series WHERE title=$1),array_agg(id::text ORDER BY id) FROM library_items WHERE title=$1", label).Scan(&parent, &ids); err != nil {
		t.Fatal(err)
	}
	api := Router(HealthChecks{}, slog.New(slog.DiscardHandler), "", nil, nil, tts.Mock{}, &persistence.Library{Pool: pool})
	send := func(method, path, key string, v int) {
		t.Helper()
		data, _ := json.Marshal(map[string]any{"expectedVersion": v, key: ids})
		if len(data) <= MaxJSONBytes {
			t.Fatal(len(data))
		}
		req := httptest.NewRequest(method, "http://localhost/api/v1/series/"+parent+path, strings.NewReader(string(data)))
		req.Header.Set("Content-Type", "application/json")
		if v == 2 {
			req.ContentLength = -1
		}
		res := httptest.NewRecorder()
		api.ServeHTTP(res, req)
		if res.Code != 200 {
			t.Fatal(res.Code, res.Body)
		}
	}
	send("POST", "/items", "itemIds", 1)
	slices.Reverse(ids)
	send("PUT", "/order", "orderedItemIds", 2)
	var ordered []string
	if err := pool.QueryRow(ctx, "SELECT array_agg(id::text ORDER BY series_position) FROM library_items WHERE series_id=$1", parent).Scan(&ordered); err != nil || !slices.Equal(ids, ordered) {
		t.Fatal(err, len(ordered))
	}
}
