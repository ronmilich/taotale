-- name: BrowseLibrary :many
WITH members AS (
    SELECT i.series_id,
        count(i.published_at) AS published,
        count(*) FILTER (WHERE i.published_at IS NULL) AS drafts,
        count(i.difficulty) AS classified,
        bool_or(i.difficulty = sqlc.arg(difficulty)::text) AS matches_level,
        CASE WHEN count(i.published_at) = 0 THEN NULL
             WHEN bool_and(i.reading_status = 'completed') THEN 'completed'
             WHEN bool_and(i.reading_status = 'new') THEN 'new'
             ELSE 'in_progress' END AS progress
    FROM public.library_items i
    WHERE i.user_id = (SELECT u.id FROM public.users u WHERE u.singleton)
      AND i.language_code = sqlc.arg(language_code) AND i.series_id IS NOT NULL
    GROUP BY i.series_id
), eligible AS (
    SELECT 'item'::text AS kind, i.id, i.title, i.created_at
    FROM public.library_items i
    WHERE i.user_id = (SELECT u.id FROM public.users u WHERE u.singleton)
      AND i.language_code = sqlc.arg(language_code)
      AND sqlc.arg(content_type)::text <> 'series'
      AND (i.series_id IS NULL OR sqlc.arg(include_members)::boolean)
      AND (sqlc.arg(pattern)::text = '' OR i.title ILIKE sqlc.arg(pattern))
      AND (sqlc.arg(status)::text = 'all' OR (i.published_at IS NOT NULL) = (sqlc.arg(status) = 'published'))
      AND (sqlc.arg(difficulty) = '' OR COALESCE(i.difficulty, 'unspecified') = sqlc.arg(difficulty))
      AND (sqlc.arg(reading)::text = 'all' OR i.reading_status = sqlc.arg(reading))
      AND (NOT sqlc.arg(favorites_only)::boolean OR i.is_favorite)
      AND (COALESCE(cardinality(sqlc.arg(topic_ids)::uuid[]), 0) = 0 OR EXISTS (
          SELECT 1 FROM public.item_topics it WHERE it.user_id = i.user_id AND it.item_id = i.id
          AND it.topic_id = ANY(sqlc.arg(topic_ids)::uuid[])))
    UNION ALL
    SELECT 'series'::text, s.id, s.title, s.created_at
    FROM public.library_series s LEFT JOIN members m ON m.series_id = s.id
    WHERE s.user_id = (SELECT u.id FROM public.users u WHERE u.singleton)
      AND s.language_code = sqlc.arg(language_code)
      AND sqlc.arg(content_type) <> 'items'
      AND (sqlc.arg(pattern) = '' OR s.title ILIKE sqlc.arg(pattern))
      AND (sqlc.arg(status) = 'all' OR (sqlc.arg(status) = 'published' AND m.published > 0)
           OR (sqlc.arg(status) = 'draft' AND m.drafts > 0))
      AND (sqlc.arg(difficulty) = '' OR m.matches_level
           OR (sqlc.arg(difficulty) = 'unspecified' AND COALESCE(m.classified, 0) = 0))
      AND (sqlc.arg(reading) = 'all' OR m.progress = sqlc.arg(reading))
      AND (NOT sqlc.arg(favorites_only) OR s.is_favorite)
      AND (COALESCE(cardinality(sqlc.arg(topic_ids)::uuid[]), 0) = 0 OR EXISTS (
          SELECT 1 FROM public.series_topics st WHERE st.series_id = s.id
          AND st.topic_id = ANY(sqlc.arg(topic_ids)::uuid[])))
), ranked AS (
    SELECT e.kind, e.id, row_number() OVER (ORDER BY
        CASE WHEN sqlc.arg(sort_order)::text = 'title_asc' THEN lower(e.title) END ASC NULLS LAST,
        CASE WHEN sqlc.arg(sort_order) = 'title_desc' THEN lower(e.title) END DESC NULLS LAST,
        CASE WHEN sqlc.arg(sort_order) = 'oldest' THEN e.created_at END ASC,
        CASE WHEN sqlc.arg(sort_order) = 'newest' THEN e.created_at END DESC,
        e.kind, e.id DESC) AS ordinal
    FROM eligible e
)
-- Even an exhausted page needs its total so the client can clamp it.
SELECT totals.total, COALESCE(r.kind, '')::text AS kind, r.id
FROM (SELECT count(*) AS total FROM eligible) totals
LEFT JOIN ranked r ON r.ordinal > sqlc.arg(page_offset)::bigint
    AND r.ordinal <= sqlc.arg(page_offset)::bigint + sqlc.arg(page_size)::int
ORDER BY r.ordinal;

-- name: LibraryCardItems :many
SELECT i.id, i.language_code, i.title, i.description, i.cover_image_id, i.difficulty,
       i.is_favorite, i.created_at, i.updated_at, i.published_at, i.reading_status,
       i.series_id, i.series_position, s.title AS parent_title, s.version AS parent_version,
       i.active_audio_asset_id, a.storage_key, a.byte_size, a.duration_ms, a.sha256, a.created_at AS asset_created
FROM public.library_items i JOIN public.users u ON u.id = i.user_id
LEFT JOIN public.library_series s ON s.id = i.series_id AND s.user_id = i.user_id
LEFT JOIN public.audio_assets a ON a.id = i.active_audio_asset_id AND a.user_id = i.user_id
    AND a.language_code = i.language_code AND i.published_at IS NOT NULL
WHERE u.singleton AND i.id = ANY(sqlc.arg(item_ids)::uuid[]);

-- name: LibraryCardSeries :many
SELECT s.* FROM public.library_series s JOIN public.users u ON u.id = s.user_id
WHERE u.singleton AND s.id = ANY(sqlc.arg(series_ids)::uuid[]);
