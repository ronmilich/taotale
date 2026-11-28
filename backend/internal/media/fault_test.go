package media

import (
	"errors"
	"io/fs"
	"os"
	"testing"
)

func TestMediaFaults(t *testing.T) {
	if got := StorageFault(&os.PathError{Op: "open", Path: "private", Err: fs.ErrPermission}); got != Permission {
		t.Fatal(got)
	}
	_, err := OpenAudio(t.TempDir(), "missing.mp3", 1)
	if !errors.Is(err, ErrAudioUnavailable) || !errors.Is(err, Missing) {
		t.Fatal(err)
	}
}
