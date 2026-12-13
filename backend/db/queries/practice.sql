-- name: CheckPracticeLanguage :one
SELECT code FROM public.learning_languages WHERE enabled AND code = $1;

-- name: CountPracticeIntroductions :one
SELECT count(*) FROM public.review_events
WHERE user_id = (SELECT id FROM public.users WHERE singleton)
  AND language_code = $1 AND local_day = $2
  AND effective_rating IS NOT NULL AND previous_review_at IS NULL;

-- name: GetUnfinishedPractice :one
SELECT s.id, s.language_code, s.workflow, s.direction, s.status, s.version,
       s.controller_epoch, s.initial_size,
       (SELECT count(*) FROM public.review_events e WHERE e.session_id = s.id
           AND e.kind = 'INITIAL' AND e.effective_rating IS NOT NULL) AS rated_initial,
       (SELECT count(*) FROM public.review_events e WHERE e.session_id = s.id
           AND e.kind <> 'INITIAL' AND e.effective_rating IS NOT NULL) AS rated_retries,
       (count(*) FILTER (WHERE c.pending_kind='RETRY_1') +
       CASE WHEN count(*) FILTER (WHERE c.excluded_kind='INITIAL')=0
            THEN count(*) FILTER (WHERE c.pending_kind='RETRY_2') ELSE 0 END)::bigint AS pending_retries,
       count(*) FILTER (WHERE c.excluded_kind = 'INITIAL') AS excluded_initial,
       count(*) FILTER (WHERE c.excluded_kind IN ('RETRY_1','RETRY_2')) AS excluded_retries
FROM public.practice_sessions s
JOIN public.practice_session_cards c ON c.session_id = s.id
WHERE s.user_id = (SELECT id FROM public.users WHERE singleton) AND s.ended_at IS NULL
GROUP BY s.id;

-- name: CountPracticeMatches :one
WITH matches AS (
    SELECT v.id, v.status, m.due_at
    FROM public.vocabulary_entries v
    CROSS JOIN (SELECT 'RECOGNITION'::text AS direction UNION ALL SELECT 'ACTIVE_RECALL') d
    LEFT JOIN public.practice_cards m
      ON (m.vocabulary_entry_id, m.direction) = (v.id, d.direction)
    WHERE v.user_id = (SELECT id FROM public.users WHERE singleton)
      AND v.language_code = sqlc.arg(language_code)::text
      AND btrim(v.word, sqlc.arg(whitespace)::text) <> '' AND btrim(v.meaning, sqlc.arg(whitespace)::text) <> ''
      AND (sqlc.arg(practice_direction)::text = 'MIXED' OR d.direction = sqlc.arg(practice_direction)::text)
      AND (sqlc.arg(practice_status)::text = 'ALL' OR v.status = sqlc.arg(practice_status)::text)
      AND (coalesce(cardinality(sqlc.arg(topics)::uuid[]), 0) = 0 OR EXISTS (
          SELECT 1 FROM public.vocabulary_topics t
          WHERE t.vocabulary_entry_id = v.id AND t.topic_id = ANY(sqlc.arg(topics)::uuid[])))
      AND (coalesce(cardinality(sqlc.arg(items)::uuid[]), 0) = 0 OR EXISTS (
          SELECT 1 FROM public.vocabulary_references r
          WHERE r.vocabulary_entry_id = v.id AND r.library_item_id = ANY(sqlc.arg(items)::uuid[])))
      AND (sqlc.arg(failures)::bigint = 0 OR (v.id, d.direction) IN (
          SELECT c.vocabulary_entry_id, c.direction
          FROM public.review_events e JOIN public.practice_session_cards c ON c.id = e.session_card_id
          WHERE e.user_id = (SELECT id FROM public.users WHERE singleton)
            AND e.language_code = sqlc.arg(language_code)::text AND e.kind = 'INITIAL' AND e.effective_rating = 'AGAIN'
          GROUP BY c.vocabulary_entry_id, c.direction HAVING count(*) >= sqlc.arg(failures)))
)
SELECT count(DISTINCT id) AS matching_entries, count(*) AS eligible_cards,
       count(*) FILTER (WHERE due_at <= sqlc.arg(selection_time)::timestamptz) AS due_cards,
       count(*) FILTER (WHERE due_at < sqlc.arg(selection_time)::timestamptz) AS overdue_cards,
       count(due_at) AS practiced_cards,
       count(*) FILTER (WHERE due_at IS NULL AND status = 'LEARNING') AS new_learning
FROM matches;

-- name: ListPracticeCandidates :many
WITH matches AS (
    SELECT v.id, d.direction, v.status, v.created_at, m.due_at, m.stability,
           m.difficulty, m.last_review_at, m.interval_days, m.algorithm, m.parameter_set, m.policy
    FROM public.vocabulary_entries v
    CROSS JOIN (SELECT 'RECOGNITION'::text AS direction UNION ALL SELECT 'ACTIVE_RECALL') d
    LEFT JOIN public.practice_cards m
      ON (m.vocabulary_entry_id, m.direction) = (v.id, d.direction)
    WHERE v.user_id = (SELECT id FROM public.users WHERE singleton)
      AND v.language_code = sqlc.arg(language_code)::text
      AND btrim(v.word, sqlc.arg(whitespace)::text) <> '' AND btrim(v.meaning, sqlc.arg(whitespace)::text) <> ''
      AND (sqlc.arg(practice_direction)::text = 'MIXED' OR d.direction = sqlc.arg(practice_direction)::text)
      AND (sqlc.arg(practice_status)::text = 'ALL' OR v.status = sqlc.arg(practice_status)::text)
      AND (coalesce(cardinality(sqlc.arg(topics)::uuid[]), 0) = 0 OR EXISTS (
          SELECT 1 FROM public.vocabulary_topics t
          WHERE t.vocabulary_entry_id = v.id AND t.topic_id = ANY(sqlc.arg(topics)::uuid[])))
      AND (coalesce(cardinality(sqlc.arg(items)::uuid[]), 0) = 0 OR EXISTS (
          SELECT 1 FROM public.vocabulary_references r
          WHERE r.vocabulary_entry_id = v.id AND r.library_item_id = ANY(sqlc.arg(items)::uuid[])))
      AND (sqlc.arg(failures)::bigint = 0 OR (v.id, d.direction) IN (
          SELECT c.vocabulary_entry_id, c.direction
          FROM public.review_events e JOIN public.practice_session_cards c ON c.id = e.session_card_id
          WHERE e.user_id = (SELECT id FROM public.users WHERE singleton)
            AND e.language_code = sqlc.arg(language_code)::text AND e.kind = 'INITIAL' AND e.effective_rating = 'AGAIN'
          GROUP BY c.vocabulary_entry_id, c.direction HAVING count(*) >= sqlc.arg(failures)))
),
admitted AS (
    SELECT * FROM matches
    WHERE NOT sqlc.arg(daily)::boolean OR due_at <= sqlc.arg(selection_time)::timestamptz
    UNION ALL
    (SELECT * FROM matches
     WHERE sqlc.arg(daily)::boolean AND due_at IS NULL AND status = 'LEARNING'
     ORDER BY created_at, id, direction COLLATE "C" LIMIT sqlc.arg(remaining)::integer)
)
SELECT id::text AS entry_id, direction::text AS card_direction, status, created_at,
       due_at, coalesce(stability,0)::float8 AS stability, coalesce(difficulty,0)::float8 AS difficulty,
       last_review_at, coalesce(interval_days,0)::integer AS interval_days, coalesce(algorithm,'')::text AS algorithm,
       coalesce(parameter_set,'')::text AS parameter_set, coalesce(policy,'')::text AS policy
FROM admitted;
