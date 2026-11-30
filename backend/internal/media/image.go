package media

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"errors"
	"image"
	_ "image/jpeg"
	_ "image/png"
	"io"
	"os"

	_ "golang.org/x/image/webp"
)

const MaxCoverBytes = 5 * 1024 * 1024
const maxCoverDimension = 4096

var (
	ErrCoverTooLarge = errors.New("cover exceeds encoded size limit")
	ErrInvalidCover  = errors.New("invalid cover format or dimensions")
	coverDecoders    = make(chan struct{}, 2)
)

type Cover struct {
	Size          int64
	Width, Height int32
	Checksum      []byte
}

// SaveCover validates the whole image before atomically making its immutable file available.
func SaveCover(ctx context.Context, mediaRoot, key string, source io.Reader, contentType string) (Cover, error) {
	root, err := os.OpenRoot(mediaRoot)
	if err != nil {
		return Cover{}, err
	}
	defer root.Close()
	stage := "staging/" + rand.Text()
	release := Lease(mediaRoot, stage)
	defer release()
	file, err := root.OpenFile(stage, os.O_CREATE|os.O_EXCL|os.O_RDWR, 0600)
	if err != nil {
		return Cover{}, err
	}
	defer root.Remove(stage)
	defer file.Close()

	digest := sha256.New()
	size, err := io.Copy(io.MultiWriter(file, digest), io.LimitReader(source, MaxCoverBytes+1))
	if err != nil {
		return Cover{}, err
	}
	if size > MaxCoverBytes {
		return Cover{}, ErrCoverTooLarge
	}
	if _, err := file.Seek(0, io.SeekStart); err != nil {
		return Cover{}, err
	}
	cfg, format, err := image.DecodeConfig(file)
	if err != nil || cfg.Width < 1 || cfg.Height < 1 || cfg.Width > maxCoverDimension || cfg.Height > maxCoverDimension ||
		contentType != "image/"+format {
		return Cover{}, ErrInvalidCover
	}
	if _, err := file.Seek(0, io.SeekStart); err != nil {
		return Cover{}, err
	}
	select {
	case coverDecoders <- struct{}{}:
		defer func() { <-coverDecoders }()
	case <-ctx.Done():
		return Cover{}, ctx.Err()
	}
	decoded, actual, err := image.Decode(file)
	if err != nil || actual != format || decoded.Bounds().Dx() != cfg.Width || decoded.Bounds().Dy() != cfg.Height {
		return Cover{}, ErrInvalidCover
	}
	if err := ctx.Err(); err != nil {
		return Cover{}, err
	}
	if err := file.Sync(); err != nil {
		return Cover{}, err
	}
	if err := file.Close(); err != nil {
		return Cover{}, err
	}
	if err := root.Rename(stage, key); err != nil {
		return Cover{}, err
	}
	return Cover{Size: size, Width: int32(cfg.Width), Height: int32(cfg.Height), Checksum: digest.Sum(nil)}, nil
}
