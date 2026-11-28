-- Existing files have no trusted digest. The read-only checker reports this explicitly.
ALTER TABLE public.audio_assets ADD COLUMN sha256 bytea CHECK (octet_length(sha256) = 32);
ALTER TABLE public.media_images ADD COLUMN sha256 bytea CHECK (octet_length(sha256) = 32);

CREATE INDEX preview_cleanup_expiry ON public.audio_generations (expires_at)
    WHERE item_id IS NULL;
CREATE INDEX items_active_audio ON public.library_items (active_audio_asset_id) WHERE active_audio_asset_id IS NOT NULL;
CREATE INDEX items_cover_image ON public.library_items (cover_image_id) WHERE cover_image_id IS NOT NULL;
CREATE INDEX revision_base_audio ON public.working_revisions (base_audio_asset_id);
