-- name: CreateLibrarySeries :one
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
