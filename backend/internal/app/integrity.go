package app

import (
	"context"
	"encoding/json"
	"errors"
	"log/slog"
	"os"

	"github.com/jackc/pgx/v5/pgxpool"
	"taotale/backend/internal/httpapi"
	"taotale/backend/internal/maintenance"
	"taotale/backend/internal/media"
	"taotale/backend/internal/persistence"
	"taotale/backend/internal/segmentation"
)

func CheckIntegrity(ctx context.Context, config Config, logger *slog.Logger, backup bool) error {
	pool, err := pgxpool.NewWithConfig(ctx, config.Database)
	if err != nil {
		return errors.New("cannot initialize PostgreSQL pool")
	}
	defer pool.Close()
	schema, err := persistence.LoadSchema()
	if err != nil {
		return err
	}
	if err := schema.Check(ctx, pool); err != nil {
		return errors.New("cannot verify database migration history")
	}
	count := 0
	err = maintenance.Check(ctx, pool, config.MediaRoot, func(f maintenance.Finding) {
		if !backup || (f.Code != "ORPHAN_FILE" && f.Code != "CHECKSUM_UNRECORDED") {
			count++
		}
		logger.Warn("Media integrity finding", "code", f.Code, "kind", f.Kind, "id", f.ID, "key", f.Key)
	})
	if err != nil {
		var fault media.Fault
		if errors.Is(err, maintenance.ErrWriterActive) || errors.As(err, &fault) || ctx.Err() != nil {
			return err
		}
		return errors.New("cannot read the media integrity snapshot")
	}
	logger.Info("Media integrity check complete", "findings", count)
	if count > 0 {
		return errors.New("media integrity check found issues")
	}
	if backup {
		zh, err := segmentation.Default("zh-CN")
		if err != nil {
			return err
		}
		ko, err := segmentation.Default("ko-KR")
		if err != nil {
			return err
		}
		return json.NewEncoder(os.Stdout).Encode(struct {
			AppVersion     string             `json:"appVersion"`
			SchemaRevision int64              `json:"schemaRevision"`
			Segmentation   []segmentation.Key `json:"segmentation"`
		}{httpapi.AppVersion, schema.Revision(), []segmentation.Key{zh, ko}})
	}
	return nil
}
