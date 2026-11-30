package main

import (
	"context"
	"flag"
	"log/slog"
	"os"
	"os/signal"
	"syscall"

	"github.com/gin-gonic/gin"
	"taotale/backend/internal/app"
)

func main() {
	listen := flag.String("listen", app.DefaultListen, "local HTTP listen address")
	integrity := flag.Bool("check-integrity", false, "check database and media integrity and exit")
	backup := flag.Bool("check-backup", false, "validate media for backup and print compatibility metadata")
	flag.Parse()
	if *integrity && *backup {
		flag.Usage()
		os.Exit(2)
	}
	logger := slog.New(slog.NewJSONHandler(os.Stderr, nil))
	gin.SetMode(gin.ReleaseMode)
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	config, err := app.LoadConfig(ctx, *listen, os.Getenv)
	if err == nil {
		if *integrity || *backup {
			err = app.CheckIntegrity(ctx, config, logger, *backup)
		} else {
			err = app.Run(ctx, config, logger)
		}
	}
	if err != nil {
		logger.Error("backend stopped", "error", err)
		os.Exit(1)
	}
}
