-- name: DeleteExpiredPreviews :exec
DELETE FROM public.audio_generations WHERE id IN (
    SELECT g.id FROM public.audio_generations g
    WHERE g.item_id IS NULL AND g.expires_at <= now() AND g.status IN ('READY', 'FAILED')
    ORDER BY g.expires_at, g.id LIMIT $1 FOR UPDATE SKIP LOCKED
);

-- Keep the newest output for each draft/revision even if a later attempt failed.
-- Release only the output link. Generation history and admission receipts survive.
-- name: DetachSupersededAudio :exec
UPDATE public.audio_generations SET audio_asset_id = NULL WHERE id IN (
    SELECT g.id FROM public.audio_generations g
    JOIN public.library_items i ON i.id = g.item_id
    WHERE g.audio_asset_id IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM public.library_items live WHERE live.active_audio_asset_id = g.audio_asset_id)
      AND NOT EXISTS (SELECT 1 FROM public.working_revisions r WHERE r.base_audio_asset_id = g.audio_asset_id)
      AND ((g.revision_id IS NULL AND i.active_audio_asset_id IS NOT NULL)
        OR EXISTS (SELECT 1 FROM public.audio_generations newer WHERE newer.item_id = g.item_id
           AND newer.revision_id IS NOT DISTINCT FROM g.revision_id
           AND newer.admission_order > g.admission_order AND newer.audio_asset_id IS NOT NULL))
    ORDER BY g.admission_order LIMIT $1 FOR UPDATE OF g SKIP LOCKED
);

-- name: CollectUnusedAudio :many
DELETE FROM public.audio_assets WHERE id IN (
    SELECT a.id FROM public.audio_assets a
    WHERE NOT EXISTS (SELECT 1 FROM public.audio_generations g WHERE g.audio_asset_id = a.id)
      AND NOT EXISTS (SELECT 1 FROM public.library_items i WHERE i.active_audio_asset_id = a.id)
      AND NOT EXISTS (SELECT 1 FROM public.working_revisions r WHERE r.base_audio_asset_id = a.id)
    ORDER BY a.id LIMIT $1 FOR UPDATE SKIP LOCKED
) RETURNING storage_key;

-- A previously claimed cover can also become unused through replacement.
-- name: CollectUnusedCovers :many
DELETE FROM public.media_images WHERE id IN (
    SELECT m.id FROM public.media_images m
    WHERE (m.expires_at IS NULL OR m.expires_at <= now())
      AND NOT EXISTS (SELECT 1 FROM public.library_items i WHERE i.cover_image_id = m.id)
      AND NOT EXISTS (SELECT 1 FROM public.library_series s WHERE s.cover_image_id = m.id)
    ORDER BY m.id LIMIT $1 FOR UPDATE SKIP LOCKED
) RETURNING storage_key;

-- A lost commit response can release the local lease before PostgreSQL resolves
-- the insert. Skip this batch if there is still an uncommitted media writer.
-- name: LockMediaReferences :exec
LOCK TABLE public.audio_assets, public.media_images IN SHARE MODE NOWAIT;

-- name: ReferencedMediaFiles :many
SELECT storage_key FROM public.audio_assets WHERE storage_key = ANY(sqlc.arg(keys)::text[])
UNION ALL
SELECT storage_key FROM public.media_images WHERE storage_key = ANY(sqlc.arg(keys)::text[]);

-- name: IntegrityMediaPage :many
SELECT m.kind, m.id, m.storage_key, m.byte_size, m.duration_ms, m.sha256 FROM (
    SELECT 'audio'::text AS kind, a.id, a.storage_key, a.byte_size, a.duration_ms, a.sha256 FROM public.audio_assets a
    UNION ALL
    SELECT 'image'::text, i.id, i.storage_key, i.size_bytes, 0::bigint, i.sha256 FROM public.media_images i
) m WHERE (m.kind, m.id) > (sqlc.arg(after_kind)::text, sqlc.arg(after_id)::uuid)
ORDER BY m.kind, m.id LIMIT sqlc.arg(batch_size);
-- name: LockIntegritySnapshot :one
-- Share the generation worker's leadership lock for the duration of the read-only check.
SELECT pg_try_advisory_xact_lock_shared(843672910197::bigint)::boolean;
