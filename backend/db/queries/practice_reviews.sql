-- name: LockPracticeSession :one
SELECT * FROM public.practice_sessions WHERE id=$1 AND user_id=$2 FOR UPDATE;

-- name: LockLivePracticeCard :one
SELECT c.* FROM public.practice_session_cards c
JOIN public.vocabulary_entries v ON v.id=c.vocabulary_entry_id AND v.content_revision=c.content_revision
WHERE c.session_id=$1 AND c.id=$2 AND v.user_id=$3 AND v.language_code=$4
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
WITH candidates AS (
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
       coalesce((SELECT max(other.last_exposure_sequence) FROM public.practice_session_cards other
                 WHERE other.session_id=c.session_id AND other.vocabulary_entry_id=c.vocabulary_entry_id),0)::bigint AS exposure
FROM candidates c ORDER BY c.last_exposure_sequence;

-- name: AdvancePracticeSession :one
UPDATE public.practice_sessions SET version=version+1,next_sequence=next_sequence+1,
    current_card_id=$2,current_attempt_id=$3,attempt_kind=$4,phase=$5,
    undo_attempt_id=$6,undo_checkpoint=$7,status=$8,ended_at=$9
WHERE id=$1 RETURNING *;

-- name: FindOriginalPracticeRating :many
SELECT attempt_id,original_rating FROM public.review_events
WHERE session_id=$1 AND original_mutation_key=$2 LIMIT 2;
