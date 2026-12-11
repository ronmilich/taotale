-- name: LockImportKey :exec
-- Same key waits for the first transaction to finish. A hash collision only serializes callers.
SELECT pg_advisory_xact_lock(hashtextextended('taotale:import:' || sqlc.arg(idempotency_key)::uuid::text, 0));

-- name: GetImportExecution :one
SELECT * FROM public.vocabulary_import_executions
WHERE user_id = (SELECT id FROM public.users WHERE singleton) AND idempotency_key = $1;

-- name: LockEnabledImportLanguage :one
SELECT code FROM public.learning_languages WHERE enabled AND code = $1 FOR SHARE;

-- name: LockImportWords :many
SELECT * FROM public.vocabulary_entries
WHERE user_id = (SELECT id FROM public.users WHERE singleton) AND language_code = sqlc.arg(language_code)
    AND normalized_word_key = ANY(sqlc.arg(keys)::text[])
ORDER BY id FOR UPDATE;

-- name: RecordImportExecution :one
INSERT INTO public.vocabulary_import_executions
    (user_id, language_code, idempotency_key, intent_hash, created_ids, updated_count, skipped_count, sync_state)
VALUES ((SELECT id FROM public.users WHERE singleton), $1, $2, $3, $4, $5, $6, $7)
RETURNING *;
