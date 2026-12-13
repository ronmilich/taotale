-- name: PracticeResultPage :one
-- Keep snapshots out of the aggregate and sort. Each direction has at most
-- three effective events per session and stops on its first successful retry.
WITH per_card AS (
    SELECT e.session_card_id,
        max(e.effective_rating) FILTER (WHERE e.kind='INITIAL') AS initial,
        count(*) FILTER (WHERE e.effective_rating='AGAIN') AS again_count,
        count(*) FILTER (WHERE e.effective_rating='HARD') AS hard_count,
        bool_or(e.kind<>'INITIAL' AND e.effective_rating<>'AGAIN') AS recovered
    FROM public.review_events e
    WHERE e.session_id=sqlc.arg(session_id) AND e.effective_rating IS NOT NULL
    GROUP BY e.session_card_id
), classified AS (
    SELECT p.*, CASE WHEN p.initial='AGAIN' AND NOT p.recovered THEN 1
                     WHEN p.initial='AGAIN' THEN 2 WHEN p.initial='HARD' THEN 3 END AS priority
    FROM per_card p
), page AS (
    SELECT a.*, c.vocabulary_entry_id, c.direction
    FROM classified a JOIN public.practice_session_cards c ON c.id=a.session_card_id
    WHERE c.session_id=sqlc.arg(session_id) AND a.priority IS NOT NULL
    ORDER BY a.priority, a.again_count DESC, a.hard_count DESC, c.vocabulary_entry_id, c.direction COLLATE "C"
    LIMIT sqlc.arg(page_size) OFFSET sqlc.arg(page_offset)
)
SELECT count(*) FILTER (WHERE initial='AGAIN') AS again,
       count(*) FILTER (WHERE initial='HARD') AS hard,
       count(*) FILTER (WHERE initial='GOOD') AS good,
       count(*) FILTER (WHERE initial='EASY') AS easy,
       count(*) FILTER (WHERE priority=2) AS recovered,
       count(priority) AS difficult_total,
       (SELECT coalesce(jsonb_agg(jsonb_build_object(
           'vocabularyEntryId', d.vocabulary_entry_id, 'direction', d.direction,
           'word', c.word, 'meaning', c.meaning, 'reading', c.reading,
           'outcome', CASE d.priority WHEN 1 THEN 'UNRESOLVED' WHEN 2 THEN 'RECOVERED' ELSE 'INITIAL_HARD' END,
           'againCount', d.again_count, 'hardCount', d.hard_count)
           ORDER BY d.priority, d.again_count DESC, d.hard_count DESC, d.vocabulary_entry_id, d.direction COLLATE "C"),'[]')
        FROM page d JOIN public.practice_session_cards c ON c.id=d.session_card_id)::jsonb AS difficult_cards
FROM classified;

-- name: PracticeHistoryByCard :many
-- Group inside PostgreSQL. The service receives one row per historical
-- vocabulary direction, independent of the number of sessions and retries.
WITH attempts AS (
    SELECT e.session_card_id, CASE WHEN e.kind='INITIAL' THEN e.effective_rating END AS initial,
        e.kind='INITIAL' AND e.previous_review_at IS NULL AS introduced,
        e.kind='INITIAL' AND e.previous_due_at<=e.reviewed_at
            AND e.reviewed_at-e.previous_review_at>=interval '24 hours' AS delayed,
        e.kind='INITIAL' AND e.previous_due_at>e.reviewed_at AS early,
        e.kind='INITIAL' AND e.reviewed_at-e.previous_review_at<interval '24 hours' AS short_interval
    FROM public.review_events e
    WHERE e.user_id=(SELECT id FROM public.users WHERE singleton) AND e.language_code=sqlc.arg(language_code)
      AND e.reviewed_at>=sqlc.arg(start_at) AND e.reviewed_at<sqlc.arg(end_at) AND e.effective_rating IS NOT NULL
)
SELECT c.vocabulary_entry_id, c.direction, count(*) AS attempts,
       count(*) FILTER (WHERE a.initial='AGAIN') AS again,
       count(*) FILTER (WHERE a.initial='HARD') AS hard,
       count(*) FILTER (WHERE a.initial='GOOD') AS good,
       count(*) FILTER (WHERE a.initial='EASY') AS easy,
       count(*) FILTER (WHERE a.initial='AGAIN' AND EXISTS (
           SELECT 1 FROM public.review_events r WHERE r.session_card_id=a.session_card_id
             AND r.kind<>'INITIAL' AND r.effective_rating<>'AGAIN'
             AND r.reviewed_at>=sqlc.arg(start_at) AND r.reviewed_at<sqlc.arg(end_at))) AS recovered,
       count(*) FILTER (WHERE a.introduced) AS introduced,
       count(*) FILTER (WHERE a.introduced AND a.initial<>'AGAIN') AS new_successes,
       count(*) FILTER (WHERE a.delayed) AS delayed,
       count(*) FILTER (WHERE a.delayed AND a.initial<>'AGAIN') AS delayed_successes,
       count(*) FILTER (WHERE a.early) AS early,
       count(*) FILTER (WHERE a.early AND a.initial<>'AGAIN') AS early_successes,
       count(*) FILTER (WHERE a.short_interval) AS short_interval,
       count(*) FILTER (WHERE a.short_interval AND a.initial<>'AGAIN') AS short_successes
FROM attempts a JOIN public.practice_session_cards c ON c.id=a.session_card_id
WHERE sqlc.arg(scope)::text='MIXED' OR c.direction=sqlc.arg(scope)
GROUP BY c.vocabulary_entry_id, c.direction;

-- name: PracticeActivityDays :many
SELECT e.local_day, count(*) AS attempts,
       count(*) FILTER (WHERE e.previous_review_at IS NULL) AS introductions,
       count(*) FILTER (WHERE e.kind='INITIAL') AS initial,
       count(*) FILTER (WHERE e.kind='INITIAL' AND e.effective_rating='AGAIN') AS failures
FROM public.review_events e
WHERE e.user_id=(SELECT id FROM public.users WHERE singleton) AND e.language_code=sqlc.arg(language_code)
  AND e.reviewed_at>=sqlc.arg(start_at) AND e.reviewed_at<sqlc.arg(end_at) AND e.effective_rating IS NOT NULL
  AND (sqlc.arg(scope)::text='MIXED' OR EXISTS (
      SELECT 1 FROM public.practice_session_cards c WHERE c.id=e.session_card_id AND c.direction=sqlc.arg(scope)))
GROUP BY e.local_day ORDER BY e.local_day;

-- name: PracticeSessionOutcomes :one
-- Count terminal sessions once on their end instant, including zero-review ends.
SELECT count(*) FILTER (WHERE s.status='COMPLETED') AS completed,
       count(*) FILTER (WHERE s.status='ENDED_EARLY') AS ended_early
FROM public.practice_sessions s
WHERE s.user_id=(SELECT id FROM public.users WHERE singleton) AND s.language_code=sqlc.arg(language_code)
  AND s.ended_at>=sqlc.arg(start_at) AND s.ended_at<sqlc.arg(end_at)
  AND (sqlc.arg(scope)::text='MIXED' OR EXISTS (
      SELECT 1 FROM public.practice_session_cards c WHERE c.session_id=s.id AND c.direction=sqlc.arg(scope)));
