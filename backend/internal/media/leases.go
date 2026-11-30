// Package media manages files in the single backend process that owns the worker lock.
package media

import (
	"path/filepath"
	"sync"
)

// Readers and producers hold a lease until close or until their DB commit completes.
// A sweep reserves idle keys before looking up references, so a promotion cannot
// slip between that lookup and unlink. Busy keys are revisited on a later sweep.
var leases = struct {
	sync.Mutex
	readers  map[string]int
	deleting map[string]chan struct{}
}{readers: make(map[string]int), deleting: make(map[string]chan struct{})}

func Lease(root, key string) func() {
	path := filepath.Join(root, key)
	leases.Lock()
	for leases.deleting[path] != nil {
		done := leases.deleting[path]
		leases.Unlock()
		<-done
		leases.Lock()
	}
	leases.readers[path]++
	leases.Unlock()
	return sync.OnceFunc(func() {
		leases.Lock()
		defer leases.Unlock()
		leases.readers[path]--
		if leases.readers[path] == 0 {
			delete(leases.readers, path)
		}
	})
}

func ReserveIdle(root string, keys []string) ([]string, func()) {
	done := make(chan struct{})
	var reserved []string
	leases.Lock()
	for _, key := range keys {
		path := filepath.Join(root, key)
		if leases.readers[path] == 0 && leases.deleting[path] == nil {
			leases.deleting[path] = done
			reserved = append(reserved, key)
		}
	}
	leases.Unlock()
	return reserved, func() {
		leases.Lock()
		defer leases.Unlock()
		for _, key := range reserved {
			delete(leases.deleting, filepath.Join(root, key))
		}
		close(done)
	}
}
