-- name: LockImportSyncWorker :one
SELECT pg_try_advisory_xact_lock(hashtextextended('taotale:import-sync', 0))::boolean;

-- name: GetNextImportSync :one
SELECT * FROM public.vocabulary_import_executions
WHERE sync_state IN ('PENDING', 'PROCESSING')
ORDER BY created_at, id LIMIT 1 FOR UPDATE;

-- name: LockNextImportSyncItem :one
SELECT * FROM public.library_items
WHERE user_id = sqlc.arg(user_id) AND language_code = sqlc.arg(language_code)
    AND published_at <= sqlc.arg(imported_at)
    AND (sqlc.narg(after_item_id)::uuid IS NULL OR id > sqlc.narg(after_item_id))
ORDER BY id LIMIT 1 FOR UPDATE;

-- name: RecordImportSyncProgress :exec
UPDATE public.vocabulary_import_executions
SET sync_state = 'PROCESSING', sync_after_item_id = sqlc.arg(item_id),
    sync_matching_items = sync_matching_items + sqlc.arg(matching_items)::bigint,
    sync_created_references = sync_created_references + sqlc.arg(created_refs)::bigint
WHERE id = sqlc.arg(id);

-- name: CompleteImportSync :exec
UPDATE public.vocabulary_import_executions AS e
SET sync_state = 'COMPLETED', sync_processed_words = (
    SELECT count(*) FROM public.vocabulary_entries AS v
    WHERE v.user_id = e.user_id AND v.language_code = e.language_code AND v.id = ANY(e.created_ids)
)
WHERE e.id = $1;

-- name: FailImportSync :exec
UPDATE public.vocabulary_import_executions
SET sync_state = 'FAILED', sync_error_code = sqlc.arg(error_code),
    sync_failed_attempts = sync_failed_attempts + 1
WHERE id = sqlc.arg(id);

-- name: RequeueImportSync :one
UPDATE public.vocabulary_import_executions AS e
SET sync_state = 'PENDING', sync_error_code = NULL
WHERE e.id = sqlc.arg(id) AND e.user_id = (SELECT u.id FROM public.users AS u WHERE singleton)
    AND sync_state = 'FAILED' AND sync_error_code = 'SYNC_FAILED' AND sync_failed_attempts < sqlc.arg(failure_limit)
RETURNING *;

-- name: GetOwnedImportSync :one
SELECT * FROM public.vocabulary_import_executions AS e
WHERE e.id = $1 AND e.user_id = (SELECT u.id FROM public.users AS u WHERE singleton);
