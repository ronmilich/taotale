package persistence

import (
	"errors"
	"testing"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"taotale/backend/internal/persistence/queries"
)

func TestSeriesMigrationPostgres(t *testing.T) {
	pool := upgradeDatabase(t)
	ctx := t.Context()
	current, err := LoadSchema()
	if err != nil {
		t.Fatal(err)
	}
	before := Schema{}
	for _, m := range current.migrations {
		if m.version <= 14 {
			before.migrations = append(before.migrations, m)
		}
	}
	if err := before.Prepare(ctx, pool); err != nil {
		t.Fatal(err)
	}
	exec := func(sql string) {
		t.Helper()
		if _, err := pool.Exec(ctx, sql); err != nil {
			t.Fatal(err)
		}
	}
	exec(`
INSERT INTO audio_assets(user_id,language_code,provider_id,voice_id,speaking_rate,strategy_id,strategy_version,
 fingerprint_format_version,source_fingerprint,storage_key,byte_size,duration_ms,segments)
SELECT id,'zh-CN','mock','v',1,'test','1',1,repeat('a',64),'audio/test.mp3',99,1200,'[{"startMs":0,"endMs":1200}]' FROM users;
INSERT INTO library_items(user_id,language_code,title,source_text,is_favorite,version,active_audio_asset_id,published_at)
SELECT user_id,language_code,'published',E'  字\r\n𠀀 ',true,7,id,now() FROM audio_assets;
INSERT INTO library_items(user_id,language_code,title) SELECT id,'zh-CN','draft' FROM users;
INSERT INTO library_items(user_id,language_code,title,published_at) SELECT id,'ko-KR','missing audio',now() FROM users;
INSERT INTO working_revisions(user_id,item_id,base_audio_asset_id,source_text)
SELECT user_id,id,active_audio_asset_id,'revision' FROM library_items WHERE title='published';
INSERT INTO vocabulary_entries(user_id,language_code,word,normalized_word_key,status,source_item_id)
SELECT user_id,language_code,'字','字','ACQUIRED',id FROM library_items WHERE title='published';
INSERT INTO vocabulary_references(user_id,language_code,vocabulary_entry_id,library_item_id,manual_linked)
SELECT user_id,language_code,id,source_item_id,true FROM vocabulary_entries;
INSERT INTO item_topics(user_id,item_id,topic_id)
SELECT i.user_id,i.id,t.id FROM library_items i JOIN topics t USING(user_id) WHERE t.system_key='history';`)
	snapshot := func() string {
		t.Helper()
		var data string
		err := pool.QueryRow(ctx, `SELECT jsonb_build_array(
 (SELECT jsonb_agg(to_jsonb(i)-'series_id'-'series_position'-'reading_status' ORDER BY id) FROM library_items i),
 (SELECT jsonb_agg(t ORDER BY item_id) FROM item_topics t),
 (SELECT jsonb_agg(a) FROM audio_assets a), (SELECT jsonb_agg(r) FROM working_revisions r),
 (SELECT jsonb_agg(v) FROM vocabulary_entries v),(SELECT jsonb_agg(v) FROM vocabulary_references v))::text`).Scan(&data)
		if err != nil {
			t.Fatal(err)
		}
		return data
	}
	check := func(query string) {
		t.Helper()
		var ok bool
		if err := pool.QueryRow(ctx, query).Scan(&ok); err != nil || !ok {
			t.Fatalf("%s: %v", query, err)
		}
	}
	saved := snapshot()
	if err := current.Prepare(ctx, pool); err != nil {
		t.Fatal(err)
	}
	if snapshot() != saved {
		t.Fatal("upgrade modified existing data")
	}
	check(`SELECT bool_and(series_id IS NULL AND series_position IS NULL AND
 reading_status IS NOT DISTINCT FROM CASE WHEN published_at IS NOT NULL THEN 'new' END) FROM library_items`)
	exec(`INSERT INTO media_images(id,owner_id,storage_key,content_type,size_bytes,width,height)
 SELECT gen_random_uuid(),id,'covers/test.png','image/png',10,1,1 FROM users`)
	q := queries.New(pool)
	var cover queries.DeleteUnreferencedCoverParams
	if err := pool.QueryRow(ctx, "SELECT owner_id,id FROM media_images").Scan(&cover.OwnerID, &cover.ID); err != nil {
		t.Fatal(err)
	}
	parents, err := InsertSeriesRows(ctx, q, []queries.CreateLibrarySeriesParams{{LanguageCode: "zh-CN", Title: "Book", CoverImageID: cover.ID}})
	if err != nil {
		t.Fatal(err)
	}
	parent := parents[0]
	if rows, err := q.GetSeriesChapters(ctx, parent.ID); err != nil || len(rows) != 0 {
		t.Fatal(rows, err)
	}
	if _, err := q.DeleteUnreferencedCover(ctx, cover); !errors.Is(err, pgx.ErrNoRows) {
		t.Fatal("deleted Series cover", err)
	}
	if rows, err := q.CollectUnusedCovers(ctx, 10); err != nil || len(rows) != 0 {
		t.Fatal(rows, err)
	}
	const setParent = "series_id=(SELECT id FROM library_series)"
	for _, assignment := range []string{setParent, "series_position=1", setParent + ", series_position=-1", setParent + ", series_position=0", "reading_status='completed'"} {
		expectDBError(t, ctx, pool, "23514", "UPDATE library_items SET "+assignment+" WHERE title='draft'")
	}
	for _, status := range []string{"NULL", "'unknown'"} {
		expectDBError(t, ctx, pool, "23514", "UPDATE library_items SET reading_status="+status+" WHERE title='published'")
	}
	expectDBError(t, ctx, pool, "23503", "UPDATE library_items SET "+setParent+",series_position=1 WHERE language_code='ko-KR'")
	// The singleton schema cannot represent two live owners. Relax only this
	// isolated fixture's singleton check to test a real foreign parent.
	exec(`ALTER TABLE users DROP CONSTRAINT users_singleton_check;
INSERT INTO users(id,singleton) VALUES(gen_random_uuid(),false);
INSERT INTO library_series(user_id,language_code,title) SELECT id,'zh-CN','foreign' FROM users WHERE NOT singleton;`)
	expectDBError(t, ctx, pool, "23503", "UPDATE library_items SET series_id=(SELECT id FROM library_series WHERE title='foreign'),series_position=1 WHERE title='draft'")
	exec("DELETE FROM library_series WHERE title='foreign'; DELETE FROM users WHERE NOT singleton; ALTER TABLE users ADD CONSTRAINT users_singleton_check CHECK(singleton)")
	exec("UPDATE library_items SET " + setParent + ",series_position=1,reading_status='in_progress' WHERE title='published'")
	expectDBError(t, ctx, pool, "23505", "UPDATE library_items SET "+setParent+",series_position=1 WHERE title='draft'")
	exec("UPDATE library_items SET " + setParent + ",series_position=2 WHERE title='draft'")
	_, err = pool.Exec(ctx, "DELETE FROM library_series")
	var restriction *pgconn.PgError
	if !errors.As(err, &restriction) || restriction.ConstraintName != "library_items_series_fk" ||
		(restriction.Code != "23503" && restriction.Code != "23001") {
		t.Fatalf("expected membership FK to prevent parent deletion, got %v", err)
	}
	exec(`SET CONSTRAINTS library_items_series_position_key DEFERRED;
UPDATE library_items SET series_position=2 WHERE title='published';
UPDATE library_items SET series_position=1 WHERE title='draft';
UPDATE library_items SET reading_status='completed' WHERE title='published';
INSERT INTO series_topics SELECT s.id,t.id FROM library_series s,topics t WHERE t.system_key='history';`)
	if err := current.Prepare(ctx, pool); err != nil {
		t.Fatal(err)
	}
	check("SELECT series_position=2 AND reading_status='completed' FROM library_items WHERE title='published'")
	if snapshot() != saved {
		t.Fatal("membership or restart modified existing data")
	}
	exec("UPDATE library_items SET series_id=NULL,series_position=NULL; DELETE FROM library_series")
	check("SELECT NOT EXISTS(SELECT FROM series_topics) AND (SELECT count(*) FROM library_items)=3 AND EXISTS(SELECT FROM topics WHERE system_key='history')")
	if rows, err := q.CollectUnusedCovers(ctx, 10); err != nil || len(rows) != 1 {
		t.Fatal(rows, err)
	}
}
