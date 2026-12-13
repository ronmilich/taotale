-- name: LockPracticeSession :one
SELECT * FROM public.practice_sessions WHERE id=$1 AND user_id=$2 FOR UPDATE;

-- name: LockLivePracticeCard :one
SELECT c.* FROM public.practice_session_cards c
JOIN public.vocabulary_entries v ON v.id=c.vocabulary_entry_id AND v.content_revision=c.content_revision
WHERE c.session_id=$1 AND c.id=$2 AND v.user_id=$3 AND v.language_code=$4 AND c.exclusion_reason IS NULL
FOR SHARE OF v;

-- name: RevealPracticeAttempt :one
UPDATE public.practice_sessions SET phase='REVEALED', version=version+1,
    undo_attempt_id=NULL, undo_checkpoint=NULL WHERE id=$1 RETURNING *;

-- name: LockPracticeMemory :one
SELECT * FROM public.practice_cards WHERE vocabulary_entry_id=$1 AND direction=$2 FOR UPDATE;

-- name: PutPracticeMemory :one
INSERT INTO public.practice_cards(vocabulary_entry_id,direction,user_id,language_code,stability,difficulty,
    algorithm,parameter_set,policy,last_review_at,interval_days,due_at)
VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
ON CONFLICT (vocabulary_entry_id,direction) DO UPDATE SET
    stability=excluded.stability, difficulty=excluded.difficulty, algorithm=excluded.algorithm,
    parameter_set=excluded.parameter_set, policy=excluded.policy, last_review_at=excluded.last_review_at,
    interval_days=excluded.interval_days, due_at=excluded.due_at, version=practice_cards.version+1
RETURNING version;

-- name: InsertPracticeReview :execrows
INSERT INTO public.review_events(attempt_id,session_id,session_card_id,user_id,language_code,sequence,kind,
    reviewed_at,local_day,timezone_name,previous_review_at,previous_due_at,word,meaning,reading,
    content_revision,original_rating,original_mutation_key,effective_rating,before_memory,after_memory)
VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$17,$19,$20)
ON CONFLICT DO NOTHING;

-- name: RecordPracticeExposure :one
UPDATE public.practice_session_cards SET pending_kind=$2,last_exposure_sequence=$3
WHERE id=$1 RETURNING id;

-- name: PracticeDispatchCandidates :many
-- Only the three most recent entries can fail spacing. Each has at most
-- two directions, so the first seven FIFO positions cover every choice.
WITH recent AS (
    -- An undone attempt can be excluded by an edit. Its reserved sequence
    -- must never supply a spacing credit, even after a subsequent rating.
    SELECT r.sequence FROM public.review_events r
    WHERE r.session_id=$1 AND r.effective_rating IS NOT NULL ORDER BY r.sequence DESC LIMIT 3
), candidates AS (
    (SELECT id,session_id,vocabulary_entry_id,initial_ordinal,pending_kind,last_exposure_sequence
     FROM public.practice_session_cards p WHERE p.session_id=$1 AND p.pending_kind='INITIAL'
     ORDER BY initial_ordinal LIMIT 1)
    UNION ALL
    (SELECT id,session_id,vocabulary_entry_id,initial_ordinal,pending_kind,last_exposure_sequence
     FROM public.practice_session_cards p WHERE p.session_id=$1 AND p.pending_kind='RETRY_1'
     ORDER BY last_exposure_sequence LIMIT 7)
    UNION ALL
    (SELECT id,session_id,vocabulary_entry_id,initial_ordinal,pending_kind,last_exposure_sequence
     FROM public.practice_session_cards p WHERE p.session_id=$1 AND p.pending_kind='RETRY_2'
     ORDER BY last_exposure_sequence LIMIT 7)
)
SELECT c.id,c.initial_ordinal,c.pending_kind,
       (SELECT count(*) FROM recent WHERE recent.sequence >
           (SELECT max(other.last_exposure_sequence) FROM public.practice_session_cards other
            WHERE other.session_id=c.session_id AND other.vocabulary_entry_id=c.vocabulary_entry_id))::bigint AS gap
FROM candidates c ORDER BY c.last_exposure_sequence;

-- name: AdvancePracticeSession :one
UPDATE public.practice_sessions SET version=version+1,next_sequence=sqlc.arg(next_sequence),
    current_card_id=$2,current_attempt_id=$3,attempt_kind=$4,phase=$5,
    undo_attempt_id=$6,undo_checkpoint=$7,status=$8,ended_at=$9
WHERE id=$1 RETURNING *;

-- name: LockPracticeReview :one
SELECT r.session_card_id, r.sequence, r.kind, r.reviewed_at, r.previous_review_at, r.previous_due_at,
       r.effective_rating, r.before_memory, r.after_memory,
       coalesce((SELECT p.sequence FROM public.review_events p
                 WHERE p.session_card_id=r.session_card_id AND p.effective_rating='AGAIN'
                   AND p.kind=CASE r.kind WHEN 'RETRY_1' THEN 'INITIAL' WHEN 'RETRY_2' THEN 'RETRY_1' END),0)::bigint AS prior_exposure
FROM public.review_events r WHERE r.session_id=$1 AND r.attempt_id=$2 FOR UPDATE;

-- name: DeletePracticeMemory :one
DELETE FROM public.practice_cards WHERE vocabulary_entry_id=$1 AND direction=$2 RETURNING version;

-- name: AppendPracticeCorrection :execrows
-- Keep the superseded FSRS output in the revision when revoking an assessment.
UPDATE public.review_events SET
    corrections=corrections || jsonb_build_object(
        'mutationKey', sqlc.arg(mutation_key)::uuid, 'at', clock_timestamp(),
        'version', sqlc.arg(applied_version)::bigint, 'rating', sqlc.narg(rating)::text,
        'previousRating', effective_rating,
        'beforeMemory', CASE WHEN effective_rating IS NULL THEN before_memory ELSE after_memory END,
        'afterMemory', CASE WHEN sqlc.narg(rating)::text IS NULL THEN before_memory ELSE sqlc.narg(memory)::jsonb END),
    effective_rating=sqlc.narg(rating)::text,
    after_memory=coalesce(sqlc.narg(memory)::jsonb,after_memory)
WHERE attempt_id=sqlc.arg(attempt_id) AND original_mutation_key<>sqlc.arg(mutation_key)
  AND NOT corrections @> jsonb_build_array(jsonb_build_object('mutationKey',sqlc.arg(mutation_key)::uuid));

-- name: RestorePracticeAttempt :one
UPDATE public.practice_sessions SET version=version+1, status='ACTIVE', ended_at=NULL,
    current_card_id=$2, current_attempt_id=undo_attempt_id, phase='REVEALED', attempt_kind=$3,
    undo_attempt_id=NULL, undo_checkpoint=NULL
WHERE id=$1 RETURNING *;

-- name: FindPracticeAssessments :many
SELECT r.attempt_id, r.original_rating AS rating, 0::bigint AS revision_version
FROM public.review_events r
WHERE r.session_id=sqlc.arg(session_id) AND r.original_mutation_key=sqlc.arg(mutation_key)
UNION ALL
SELECT e.attempt_id, coalesce(revision->>'rating','')::text, coalesce((revision->>'version')::bigint,-1)
FROM public.review_events e CROSS JOIN LATERAL jsonb_array_elements(e.corrections) revision
WHERE e.session_id=sqlc.arg(session_id) AND revision->>'mutationKey'=sqlc.arg(mutation_key)::uuid::text
LIMIT 2;
