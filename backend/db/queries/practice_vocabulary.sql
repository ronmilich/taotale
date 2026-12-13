-- name: LockMutablePractice :one
SELECT * FROM public.practice_sessions
WHERE user_id=$1 AND (ended_at IS NULL OR undo_attempt_id IS NOT NULL) FOR UPDATE;

-- name: ExcludePracticeVocabulary :one
-- A single edit or import can affect both directions and several queue tiers.
WITH affected AS (
    SELECT c.id FROM public.practice_session_cards c
    WHERE c.session_id=sqlc.arg(session_id) AND c.vocabulary_entry_id=ANY(sqlc.arg(entry_ids)::uuid[])
), excluded AS (
    UPDATE public.practice_session_cards c SET excluded_kind=c.pending_kind,
        pending_kind=NULL, exclusion_reason=sqlc.arg(reason)
    -- Completed results may retain deferred queue slots for correction.
    -- They are not outstanding attempts and cannot become new exclusions.
    WHERE sqlc.arg(current_card_id)::uuid IS NOT NULL AND c.session_id=sqlc.arg(session_id)
      AND c.id IN (SELECT id FROM affected) AND c.pending_kind IS NOT NULL
      AND (c.pending_kind<>'RETRY_2' OR NOT EXISTS (
          SELECT 1 FROM public.practice_session_cards p
          WHERE p.session_id=sqlc.arg(session_id) AND p.excluded_kind='INITIAL'))
    RETURNING c.id
)
SELECT EXISTS(SELECT 1 FROM excluded) AS changed,
       EXISTS(SELECT 1 FROM excluded WHERE id=sqlc.arg(current_card_id)::uuid) AS replace_current,
       EXISTS(SELECT 1 FROM public.review_events e WHERE e.attempt_id=sqlc.arg(undo_attempt_id)::uuid
              AND e.session_card_id IN (SELECT id FROM affected)) AS close_undo;
