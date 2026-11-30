package media

import (
	"errors"
	"io/fs"
	"syscall"
)

// Fault is a safe, stable storage diagnosis. It carries no private path or OS message.
type Fault string

func (f Fault) Error() string { return string(f) }

const (
	Full         Fault = "STORAGE_FULL"
	Permission   Fault = "STORAGE_PERMISSION_DENIED"
	Missing      Fault = "MEDIA_MISSING"
	Invalid      Fault = "MEDIA_INVALID"
	SizeMismatch Fault = "SIZE_MISMATCH"
	StorageError Fault = "STORAGE_ERROR"
)

func StorageFault(err error) Fault {
	var fault Fault
	switch {
	case errors.As(err, &fault):
		return fault
	case errors.Is(err, syscall.ENOSPC):
		return Full
	case errors.Is(err, fs.ErrPermission), errors.Is(err, syscall.EROFS):
		return Permission
	case errors.Is(err, fs.ErrNotExist):
		return Missing
	default:
		return StorageError
	}
}
