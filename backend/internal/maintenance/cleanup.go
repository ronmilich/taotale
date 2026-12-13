// Package maintenance reconciles immutable media files with their PostgreSQL references.
package maintenance

import (
	"context"
	"errors"
	"io"
	"os"
	"path"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"
	"taotale/backend/internal/media"
	"taotale/backend/internal/persistence/queries"
)

const batchSize = 64

var directories = [...]string{"staging", "audio", "images", "temporary/audio", "temporary/images"}

// Each directory keeps its position between passes. A large live prefix must
// neither starve later entries nor make one hourly pass scan the whole volume.
type Cleaner struct {
	Pool    *pgxpool.Pool
	Root    *os.Root
	cursors [len(directories)]*os.File
}

func (c *Cleaner) Close() {
	for i, f := range c.cursors {
		if f != nil {
			f.Close()
			c.cursors[i] = nil
		}
	}
}

func (c *Cleaner) Pass(ctx context.Context) error {
	q := queries.New(c.Pool)
	if err := q.DeleteExpiredPracticeReceipts(ctx); err != nil {
		return err
	}
	if err := q.DeleteExpiredPreviews(ctx, batchSize); err != nil {
		return err
	}
	if err := q.DetachSupersededAudio(ctx, batchSize); err != nil {
		return err
	}
	audio, err := q.CollectUnusedAudio(ctx, batchSize)
	if err != nil {
		return err
	}
	covers, err := q.CollectUnusedCovers(ctx, batchSize)
	if err != nil {
		return err
	}
	// Each statement has committed. If interrupted, the directory scan still finds the bytes.
	err = RemoveUnused(ctx, c.Pool, c.Root, append(audio, covers...))
	for i, dir := range directories {
		keys, _, scanErr := readBatch(c.Root, dir, &c.cursors[i])
		if scanErr == nil {
			scanErr = RemoveUnused(ctx, c.Pool, c.Root, keys)
		}
		err = errors.Join(err, scanErr)
	}
	return err
}

func readBatch(root *os.Root, dir string, cursor **os.File) ([]string, bool, error) {
	if err := media.CheckDirectory(root, dir); err != nil {
		return nil, false, err
	}
	if *cursor == nil {
		f, err := root.Open(dir)
		if err != nil {
			return nil, false, err
		}
		*cursor = f
	}
	entries, err := (*cursor).ReadDir(batchSize)
	end := len(entries) < batchSize
	if err != nil || end {
		(*cursor).Close()
		*cursor = nil
		if err != nil && !errors.Is(err, io.EOF) {
			return nil, false, err
		}
	}
	var keys []string
	for _, entry := range entries {
		if entry.Type().IsRegular() {
			keys = append(keys, dir+"/"+entry.Name())
		}
	}
	return keys, end, nil
}

// RemoveUnused acquires its connection before reserving files. Requests may
// already own a connection while waiting to open a leased file.
func RemoveUnused(ctx context.Context, pool *pgxpool.Pool, root *os.Root, keys []string) error {
	if len(keys) == 0 {
		return nil
	}
	conn, err := pool.Acquire(ctx)
	if err != nil {
		return err
	}
	defer conn.Release()
	keys, release := media.ReserveIdle(root.Name(), keys)
	defer release()
	if len(keys) == 0 {
		return nil
	}
	var unused []string
	err = pgx.BeginFunc(ctx, conn, func(tx pgx.Tx) error {
		q := queries.New(tx)
		if err := q.LockMediaReferences(ctx); err != nil {
			return err
		}
		var err error
		unused, err = unreferenced(ctx, q, keys)
		return err
	})
	var pgErr *pgconn.PgError
	if errors.As(err, &pgErr) && pgErr.Code == "55P03" {
		return nil
	} // lock_not_available
	if err != nil {
		return err
	}
	for _, key := range unused {
		if ctx.Err() != nil {
			return ctx.Err()
		}
		err = errors.Join(err, removeFile(root, key))
	}
	return err
}

// One reference query per batch covers both audio and images, including old keys.
func unreferenced(ctx context.Context, q *queries.Queries, keys []string) ([]string, error) {
	saved, err := q.ReferencedMediaFiles(ctx, keys)
	if err != nil {
		return nil, err
	}
	live := make(map[string]bool, len(saved))
	for _, key := range saved {
		live[key] = true
	}
	var unused []string
	for _, key := range keys {
		if !live[key] {
			unused = append(unused, key)
		}
	}
	return unused, nil
}

func removeFile(root *os.Root, key string) error {
	if !media.ManagedKey(key) {
		return nil
	}
	if err := media.CheckDirectory(root, path.Dir(key)); err != nil {
		return err
	}
	info, err := root.Lstat(key)
	if err == nil && info.Mode().IsRegular() {
		err = root.Remove(key)
	}
	if errors.Is(err, os.ErrNotExist) {
		return nil
	}
	return err
}
