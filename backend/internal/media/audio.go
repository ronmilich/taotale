package media

import (
	"errors"
	"os"
	"path"
	"path/filepath"
)

var ErrAudioUnavailable = errors.New("verified audio file unavailable")
var ErrAssetUnavailable = errors.New("media file unavailable")

type File struct {
	*os.File
	release func()
}

func (f *File) Close() error {
	err := f.File.Close()
	f.release()
	return err
}

func OpenAudio(mediaRoot, key string, size int64) (*File, error) {
	f, err := OpenAsset(mediaRoot, key, size)
	if err != nil {
		return nil, errors.Join(ErrAudioUnavailable, err)
	}
	return f, nil
}

func OpenAsset(mediaRoot, key string, size int64) (*File, error) {
	if size <= 0 || !validKey(key) {
		return nil, errors.Join(ErrAssetUnavailable, Invalid)
	}
	release := Lease(mediaRoot, key)
	f, err := openFile(mediaRoot, key, size)
	if err != nil {
		release()
		return nil, errors.Join(ErrAssetUnavailable, StorageFault(err))
	}
	return &File{f, release}, nil
}

func validKey(key string) bool {
	return filepath.IsLocal(key) && filepath.ToSlash(filepath.Clean(key)) == key
}

// ManagedKey limits removal to the backend's dedicated directories. Older
// recordings can still be opened through other canonical relative keys.
func ManagedKey(key string) bool {
	if !validKey(key) {
		return false
	}
	switch path.Dir(key) {
	case "audio", "images", "temporary/audio", "temporary/images", "staging":
		return true
	}
	return false
}

func CheckDirectory(root *os.Root, dir string) error {
	if parent := path.Dir(dir); parent != "." {
		if err := CheckDirectory(root, parent); err != nil {
			return err
		}
	}
	info, err := root.Lstat(dir)
	if err != nil {
		return err
	}
	if !info.IsDir() {
		return Invalid
	}
	return nil
}

func openFile(mediaRoot, key string, size int64) (*os.File, error) {
	root, err := os.OpenRoot(mediaRoot)
	if err != nil {
		return nil, err
	}
	defer root.Close()
	if err := CheckDirectory(root, path.Dir(key)); err != nil {
		return nil, err
	}
	entry, err := root.Lstat(key)
	if err != nil {
		return nil, err
	}
	if !entry.Mode().IsRegular() {
		return nil, Invalid
	}
	file, err := root.Open(key)
	if err != nil {
		return nil, err
	}
	info, err := file.Stat()
	if err != nil || !info.Mode().IsRegular() || !os.SameFile(entry, info) {
		file.Close()
		if err != nil {
			return nil, err
		}
		return nil, Invalid
	}
	if info.Size() != size {
		file.Close()
		return nil, SizeMismatch
	}
	return file, nil
}
