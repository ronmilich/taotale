-- name: SaveLibraryImportReceipt :exec
INSERT INTO public.idempotency_records (
    user_id, operation, key, request_hash,
    standalone_items_created, series_created, chapters_created, topics_created
) VALUES ($1, 'import_library', $2, $3,
    sqlc.arg(standalone_items_created)::integer, sqlc.arg(series_created)::integer,
    sqlc.arg(chapters_created)::integer, sqlc.arg(topics_created)::integer);

-- name: ResolveImportTopics :many
-- LockOwner serializes this read and insert with all Topic mutations.
WITH requested AS (
    SELECT unnest(sqlc.arg(names)::text[]) AS name, unnest(sqlc.arg(keys)::text[]) AS name_key
), created AS (
    INSERT INTO public.topics (id, user_id, name, name_key, light_background, light_text, dark_background, dark_text)
    SELECT gen_random_uuid(), sqlc.arg(user_id), r.name, r.name_key,
        sqlc.arg(light_background), sqlc.arg(light_text), sqlc.arg(dark_background), sqlc.arg(dark_text)
    FROM requested r
    WHERE NOT EXISTS (SELECT 1 FROM public.topics t WHERE t.user_id = sqlc.arg(user_id) AND t.name_key = r.name_key)
    RETURNING id, name_key
)
SELECT t.id, t.name_key, false AS created FROM public.topics t JOIN requested r USING (name_key)
WHERE t.user_id = sqlc.arg(user_id)
UNION ALL
SELECT c.id, c.name_key, true AS created FROM created c;

-- name: AddImportedItemTopics :execrows
INSERT INTO public.item_topics (user_id, item_id, topic_id)
SELECT sqlc.arg(user_id)::uuid, unnest(sqlc.arg(item_ids)::uuid[]), unnest(sqlc.arg(topic_ids)::uuid[]);

-- name: AddImportedSeriesTopics :execrows
WITH links AS (
    SELECT unnest(sqlc.arg(series_ids)::uuid[]) AS series_id, unnest(sqlc.arg(topic_ids)::uuid[]) AS topic_id
)
INSERT INTO public.series_topics (series_id, topic_id)
SELECT l.series_id, l.topic_id FROM links l
JOIN public.library_series s ON s.id = l.series_id AND s.user_id = sqlc.arg(user_id)
JOIN public.topics t ON t.id = l.topic_id AND t.user_id = s.user_id;
