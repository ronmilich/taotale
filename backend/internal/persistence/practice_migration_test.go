package persistence

import (
	"context"
	"crypto/rand"
	"os"
	"strings"
	"testing"

	"github.com/jackc/pgx/v5/pgxpool"
)

// Give each populated upgrade its own database, independent of the clean install.
func upgradeDatabase(t *testing.T) *pgxpool.Pool {
	t.Helper()
	dsn := os.Getenv("TAOTALE_TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("requires disposable PostgreSQL")
	}
	ctx := t.Context()
	config, err := pgxpool.ParseConfig(dsn)
	if err != nil || config.ConnConfig.Database != "taotale_test" {
		t.Fatal("expected taotale_test")
	}
	admin, err := pgxpool.NewWithConfig(ctx, config)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(admin.Close)
	name := "upgrade_" + strings.ToLower(rand.Text())
	if _, err := admin.Exec(ctx, "CREATE DATABASE "+name); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		if _, err := admin.Exec(context.Background(), "DROP DATABASE "+name); err != nil {
			t.Error(err)
		}
	})
	db := config.Copy()
	db.ConnConfig.Database = name
	pool, err := pgxpool.NewWithConfig(ctx, db)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(pool.Close)
	return pool
}

func TestPracticeMigrationPostgres(t *testing.T) {
	ctx := t.Context()
	pool := upgradeDatabase(t)
	current, err := LoadSchema()
	if err != nil {
		t.Fatal(err)
	}
	before := Schema{}
	for _, m := range current.migrations {
		if m.version <= 13 {
			before.migrations = append(before.migrations, m)
		}
	}
	if err := before.Prepare(ctx, pool); err != nil {
		t.Fatal(err)
	}
	if _, err := pool.Exec(ctx, `
 WITH created AS (
 INSERT INTO vocabulary_entries(user_id,language_code,word,normalized_word_key,meaning,status)
 SELECT id,'zh-CN','复习','复习','review','ACQUIRED' FROM users WHERE singleton RETURNING *
 )
 INSERT INTO vocabulary_import_executions(user_id,language_code,idempotency_key,intent_hash,created_ids,updated_count,skipped_count,sync_state)
 SELECT user_id,language_code,gen_random_uuid(),repeat('a',64),ARRAY[id],0,0,'PENDING' FROM created`); err != nil {
		t.Fatal(err)
	}
	snapshot := func() string {
		var data string
		if err := pool.QueryRow(ctx, `SELECT jsonb_build_array(to_jsonb(v)-'content_revision',to_jsonb(i))::text
 FROM vocabulary_entries v JOIN vocabulary_import_executions i ON v.id=ANY(i.created_ids)`).Scan(&data); err != nil {
			t.Fatal(err)
		}
		return data
	}
	saved := snapshot()
	for range 2 {
		if err := current.Prepare(ctx, pool); err != nil {
			t.Fatal(err)
		}
		if saved != snapshot() {
			t.Fatal("upgrade altered vocabulary or import receipt")
		}
		var intact bool
		if err := pool.QueryRow(ctx, `SELECT count(*)=1 AND min(content_revision)=1 AND NOT EXISTS(SELECT FROM practice_cards) AND NOT EXISTS(SELECT FROM review_events) FROM vocabulary_entries`).Scan(&intact); err != nil || !intact {
			t.Fatal("unexpected practice data", err)
		}
	}
}
