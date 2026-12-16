-- name: CreateLibrarySeries :batchone
INSERT INTO public.library_series (user_id, language_code, title, description, cover_image_id, is_favorite)
SELECT u.id, l.code, sqlc.arg(title), sqlc.narg(description), sqlc.narg(cover_image_id), sqlc.arg(is_favorite)
FROM public.users u CROSS JOIN public.learning_languages l
WHERE u.singleton AND l.enabled AND l.code = sqlc.arg(language_code)
RETURNING *;

-- name: LockLibrarySeries :many
SELECT s.* FROM public.library_series s JOIN public.users u ON u.id = s.user_id
WHERE u.singleton AND s.id = ANY(sqlc.arg(series_ids)::uuid[])
ORDER BY s.id FOR UPDATE OF s;

-- name: GetSeriesTitles :many
SELECT s.id, s.title FROM public.library_series s JOIN public.users u ON u.id = s.user_id
WHERE u.singleton AND s.id = ANY(sqlc.arg(series_ids)::uuid[]);

-- name: GetSeriesChapters :many
SELECT i.id, i.title, i.series_position, i.published_at, i.reading_status
FROM public.library_items i JOIN public.users u ON u.id = i.user_id
WHERE u.singleton AND i.series_id = sqlc.arg(series_id)::uuid
ORDER BY i.series_position;

-- name: AddSeriesTopics :execrows
INSERT INTO public.series_topics (series_id, topic_id)
SELECT s.id, t.id FROM public.library_series s
JOIN public.users u ON u.id = s.user_id
JOIN public.topics t ON t.user_id = s.user_id
WHERE u.singleton AND s.id = sqlc.arg(series_id) AND t.id = ANY(sqlc.arg(topic_ids)::uuid[]);

-- name: GetSeriesTopics :many
SELECT st.series_id, st.topic_id FROM public.series_topics st
JOIN public.library_series s ON s.id = st.series_id
JOIN public.users u ON u.id = s.user_id
WHERE u.singleton AND s.id = ANY(sqlc.arg(series_ids)::uuid[])
ORDER BY st.series_id, st.topic_id;

-- name: GetLibrarySeries :one
SELECT s.* FROM public.library_series s JOIN public.users u ON u.id = s.user_id
WHERE u.singleton AND s.id = $1;

-- name: PageSeries :many
SELECT s.id, s.language_code, s.title, s.version
FROM public.library_series s JOIN public.users u ON u.id = s.user_id
WHERE u.singleton AND s.language_code = sqlc.arg(language_code)
  AND s.title ILIKE sqlc.arg(pattern)::text
ORDER BY s.created_at DESC, s.id DESC
LIMIT sqlc.arg(page_size)::int OFFSET sqlc.arg(page_offset)::bigint;

-- name: CountSeries :one
SELECT count(*) FROM public.library_series s JOIN public.users u ON u.id = s.user_id
WHERE u.singleton AND s.language_code = sqlc.arg(language_code)
  AND s.title ILIKE sqlc.arg(pattern)::text;

-- name: SeriesTopicDetails :many
SELECT st.series_id, t.id, t.name, t.system_key, t.light_background, t.light_text, t.dark_background, t.dark_text,
    (SELECT count(*) FROM public.item_topics it WHERE it.user_id = t.user_id AND it.topic_id = t.id) AS usage_count,
    (SELECT count(*) FROM public.vocabulary_topics vt WHERE vt.user_id = t.user_id AND vt.topic_id = t.id) AS vocabulary_usage_count
FROM public.series_topics st
JOIN public.library_series s ON s.id = st.series_id
JOIN public.users u ON u.id = s.user_id
JOIN public.topics t ON t.id = st.topic_id AND t.user_id = s.user_id
WHERE u.singleton AND s.id = ANY(sqlc.arg(series_ids)::uuid[])
ORDER BY t.name_key, t.id;

-- name: SeriesChapterDetails :many
SELECT i.series_id, i.id, i.series_position, i.title, i.difficulty, i.published_at, i.reading_status, i.is_favorite,
       i.active_audio_asset_id, a.duration_ms, a.storage_key, a.byte_size, a.sha256, a.created_at AS asset_created
FROM public.library_items i JOIN public.users u ON u.id = i.user_id
LEFT JOIN public.audio_assets a ON a.id = i.active_audio_asset_id AND a.user_id = u.id AND a.language_code = i.language_code
WHERE u.singleton AND i.series_id = ANY(sqlc.arg(series_ids)::uuid[])
ORDER BY i.series_id, i.series_position;

-- name: ClearSeriesTopics :exec
DELETE FROM public.series_topics st USING public.library_series s, public.users u
WHERE st.series_id = s.id AND u.id = s.user_id AND u.singleton AND s.id = $1;

-- name: UpdateSeriesMetadata :one
UPDATE public.library_series s
SET title = sqlc.arg(title), description = sqlc.narg(description), cover_image_id = sqlc.narg(cover_image_id),
    version = version + 1, updated_at = clock_timestamp()
WHERE s.id = sqlc.arg(id) AND s.user_id = (SELECT u.id FROM public.users u WHERE u.singleton)
RETURNING *;

-- name: SetSeriesFavorite :one
UPDATE public.library_series s SET is_favorite = sqlc.arg(is_favorite)
WHERE s.id = sqlc.arg(id) AND s.user_id = (SELECT u.id FROM public.users u WHERE u.singleton)
RETURNING is_favorite;

-- name: DeleteSeries :execrows
DELETE FROM public.library_series s
WHERE s.id = $1 AND s.user_id = (SELECT u.id FROM public.users u WHERE u.singleton);

-- name: AdvanceSeriesVersion :one
UPDATE public.library_series s SET version = version + 1, updated_at = clock_timestamp()
WHERE s.id = $1 AND s.user_id = (SELECT u.id FROM public.users u WHERE u.singleton)
RETURNING version;

-- name: SeriesRequestCount :one
SELECT count(i.id) FROM public.library_series s JOIN public.users u ON u.id = s.user_id
LEFT JOIN public.library_items i ON i.user_id = u.id AND i.language_code = s.language_code
    AND CASE WHEN sqlc.arg(reorder)::boolean THEN i.series_id = s.id ELSE i.series_id IS NULL END
WHERE u.singleton AND s.id = sqlc.arg(series_id)
GROUP BY s.id;

-- Lock all source members and/or specific candidates, after locking the parents.
-- name: LockSeriesItems :many
SELECT i.id, i.language_code, i.series_id, i.series_position
FROM public.library_items i JOIN public.users u ON u.id = i.user_id
WHERE u.singleton AND (i.series_id = sqlc.narg(source_id)::uuid OR i.id = ANY(sqlc.arg(item_ids)::uuid[]))
ORDER BY i.id FOR UPDATE OF i;

-- name: SeriesTail :one
SELECT COALESCE(max(i.series_position), 0)::integer AS last_position
FROM public.library_items i JOIN public.users u ON u.id = i.user_id
WHERE u.singleton AND i.series_id = sqlc.arg(series_id)::uuid;

-- name: AssignSeriesItems :execrows
UPDATE public.library_items i SET series_id = sqlc.arg(series_id)::uuid,
    series_position = ordered.position::int + sqlc.arg(start_after)::int
FROM unnest(sqlc.arg(item_ids)::uuid[]) WITH ORDINALITY AS ordered(id, position)
WHERE i.id = ordered.id AND i.user_id = (SELECT u.id FROM public.users u WHERE u.singleton)
  AND (i.series_id, i.series_position) IS DISTINCT FROM
      (sqlc.arg(series_id)::uuid, ordered.position::int + sqlc.arg(start_after)::int);

-- name: DetachSeriesItems :execrows
UPDATE public.library_items i SET series_id = NULL, series_position = NULL
WHERE i.series_id = sqlc.arg(series_id)::uuid AND (sqlc.narg(item_id)::uuid IS NULL OR i.id = sqlc.narg(item_id)::uuid)
  AND i.user_id = (SELECT u.id FROM public.users u WHERE u.singleton);

-- name: CloseSeriesGap :exec
UPDATE public.library_items i SET series_position = i.series_position - 1
WHERE i.series_id = sqlc.arg(series_id)::uuid AND i.series_position > sqlc.arg(position)::int
  AND i.user_id = (SELECT u.id FROM public.users u WHERE u.singleton);
