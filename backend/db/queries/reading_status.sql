-- name: SetReadingStatus :one
UPDATE public.library_items
SET reading_status = sqlc.arg(target)::text
WHERE library_items.id = sqlc.arg(item_id)
  AND user_id = (SELECT u.id FROM public.users u WHERE u.singleton)
  AND published_at IS NOT NULL
  AND reading_status <> sqlc.arg(target)
  AND (
    sqlc.arg(manual)::boolean
    OR (active_audio_asset_id = sqlc.arg(asset_id)::uuid AND (
      (sqlc.arg(target) = 'in_progress' AND reading_status = 'new')
      OR (sqlc.arg(target) = 'completed' AND reading_status IN ('new', 'in_progress'))
    ))
  )
RETURNING reading_status;

-- name: GetReadingStatus :one
SELECT reading_status FROM public.library_items
WHERE library_items.id = sqlc.arg(item_id)
  AND user_id = (SELECT u.id FROM public.users u WHERE u.singleton);
