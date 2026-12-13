-- name: GetPracticeSession :one
SELECT s.* FROM public.practice_sessions s WHERE s.id = $1 AND s.user_id = (SELECT u.id FROM public.users u WHERE u.singleton);

-- name: GetPracticeDisplayCard :one
SELECT * FROM public.practice_session_cards WHERE session_id = $1 AND id = $2;

-- name: GetPracticeProgress :one
SELECT (count(*) FILTER (WHERE c.pending_kind='RETRY_1') +
       CASE WHEN count(*) FILTER (WHERE c.excluded_kind='INITIAL')=0
            THEN count(*) FILTER (WHERE c.pending_kind='RETRY_2') ELSE 0 END)::bigint AS pending_retries,
       count(*) FILTER (WHERE c.excluded_kind = 'INITIAL') AS excluded_initial,
       count(*) FILTER (WHERE c.excluded_kind IN ('RETRY_1','RETRY_2')) AS excluded_retries,
       (SELECT count(*) FROM public.review_events e WHERE e.session_id = sqlc.arg(session_id)
           AND e.kind = 'INITIAL' AND e.effective_rating IS NOT NULL) AS rated_initial,
       (SELECT count(*) FROM public.review_events e WHERE e.session_id = sqlc.arg(session_id)
           AND e.kind <> 'INITIAL' AND e.effective_rating IS NOT NULL) AS rated_retries
FROM public.practice_session_cards c WHERE c.session_id = sqlc.arg(session_id);

-- name: CreatePracticeSession :one
INSERT INTO public.practice_sessions(id, user_id, language_code, start_intent_hash, workflow, direction,
    requested_size, filters, initial_size, status, current_card_id, current_attempt_id, phase, attempt_kind)
VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,'ACTIVE',gen_random_uuid(),$10,'PROMPT','INITIAL')
RETURNING *;

-- name: InsertPracticeSelection :execrows
-- The deferred FK permits preallocating the first card ID in CreatePracticeSession.
WITH selected AS (
    SELECT unnest(sqlc.arg(entry_ids)::uuid[]) AS entry_id,
           unnest(sqlc.arg(directions)::text[]) AS direction,
           generate_series(1, cardinality(sqlc.arg(entry_ids)::uuid[])) AS position
)
INSERT INTO public.practice_session_cards(id, session_id, vocabulary_entry_id, direction, initial_ordinal,
    content_revision, word, meaning, reading, pending_kind)
SELECT CASE WHEN selected.position=1 THEN sqlc.arg(first_card_id)::uuid ELSE gen_random_uuid() END,
       sqlc.arg(session_id)::uuid, v.id, selected.direction, selected.position-1,
       v.content_revision, v.word, v.meaning, v.reading, 'INITIAL'
FROM selected JOIN public.vocabulary_entries v ON v.id=selected.entry_id
ORDER BY v.id, selected.direction;

-- name: SetPracticeStatus :one
UPDATE public.practice_sessions SET status=$2, version=version+1 WHERE id=$1 RETURNING *;

-- name: EndPracticeSession :one
UPDATE public.practice_sessions SET status='ENDED_EARLY', version=version+1, ended_at=clock_timestamp(),
    current_card_id=NULL, current_attempt_id=NULL, phase=NULL, attempt_kind=NULL,
    undo_attempt_id=NULL, undo_checkpoint=NULL WHERE id=$1 RETURNING *;

-- name: StopPracticeQueue :exec
UPDATE public.practice_session_cards SET pending_kind=NULL WHERE session_id=$1 AND pending_kind IS NOT NULL;

-- name: RotatePracticeController :one
UPDATE public.practice_sessions SET controller_token=gen_random_uuid(), controller_epoch=controller_epoch+1,
    version=version+1 WHERE id=$1 RETURNING *;

-- name: ClosePracticeResults :one
UPDATE public.practice_sessions SET undo_attempt_id=NULL, undo_checkpoint=NULL, version=version+1 WHERE id=$1 RETURNING *;

-- name: ClosePreviousPracticeUndo :exec
UPDATE public.practice_sessions SET undo_attempt_id=NULL, undo_checkpoint=NULL, version=version+1
WHERE user_id=$1 AND ended_at IS NOT NULL AND undo_attempt_id IS NOT NULL;

-- name: GetPracticeReceipt :one
SELECT * FROM public.practice_mutations WHERE user_id=(SELECT id FROM public.users WHERE singleton)
    AND key=$1 AND expires_at>clock_timestamp();

-- name: SavePracticeReceipt :execrows
INSERT INTO public.practice_mutations(user_id,key,session_id,operation,intent_hash,applied_version,applied_controller_epoch,attempt_id)
VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
ON CONFLICT (user_id,key) DO UPDATE SET session_id=excluded.session_id, operation=excluded.operation,
    intent_hash=excluded.intent_hash, attempt_id=excluded.attempt_id,
    applied_version=excluded.applied_version, applied_controller_epoch=excluded.applied_controller_epoch,
    created_at=excluded.created_at, expires_at=excluded.expires_at
WHERE practice_mutations.expires_at<=clock_timestamp();

-- name: DeleteExpiredPracticeReceipts :exec
DELETE FROM public.practice_mutations m USING (
    SELECT user_id,key FROM public.practice_mutations WHERE expires_at<=now()
    ORDER BY expires_at LIMIT 500 FOR UPDATE SKIP LOCKED
) expired WHERE (m.user_id,m.key)=(expired.user_id,expired.key);
