-- Both schemas are in the isolated scratch database. Only public is exported.
DO $$
BEGIN
    IF (SELECT count(*) FROM legacy.users) <> 1 THEN
        RAISE EXCEPTION 'Expected exactly one legacy owner';
    END IF;
    IF EXISTS (SELECT FROM legacy.library_items WHERE
        (status::text = 'PUBLISHED') IS DISTINCT FROM (published_at IS NOT NULL)
        OR (published_at IS NOT NULL AND active_audio_asset_id IS NULL)
        OR status::text NOT IN ('DRAFT','PUBLISHED')) THEN
        RAISE EXCEPTION 'Inconsistent legacy publication status or active pin';
    END IF;
    IF EXISTS (SELECT FROM legacy.audio_generations WHERE status::text NOT IN ('READY','FAILED'))
       OR EXISTS (SELECT FROM legacy.idempotency_records WHERE expires_at > (SELECT verified_at FROM import_settings)) THEN
        RAISE EXCEPTION 'Snapshot contains unfinished jobs or unexpired replay records';
    END IF;
    IF EXISTS (SELECT FROM legacy.topic_tags WHERE is_default <> (system_key IS NOT NULL)) THEN
        RAISE EXCEPTION 'Legacy default topic has inconsistent system identity';
    END IF;
    IF EXISTS (SELECT FROM legacy.audio_assets a, jsonb_array_elements(a.segments) s
               WHERE NOT (jsonb_strip_nulls(s) ?& ARRAY['index','text','textStart','textEnd','startMs','endMs'])) THEN
        RAISE EXCEPTION 'Legacy recording is missing transcript fields';
    END IF;
    IF EXISTS (SELECT FROM legacy.library_items i JOIN legacy.audio_assets a ON a.id=i.active_audio_asset_id
               WHERE a.item_id IS NOT NULL AND a.item_id <> i.id) THEN
        RAISE EXCEPTION 'Active recording belongs to another item';
    END IF;
END $$;

INSERT INTO public.users (id, created_at, updated_at)
SELECT id, created_at, updated_at FROM legacy.users;

INSERT INTO public.topics (id, user_id, name, name_key, system_key, light_background, light_text,
                           dark_background, dark_text, created_at, updated_at)
SELECT id, user_id, name, name_key, system_key, light_bg_color, light_text_color,
       dark_bg_color, dark_text_color, created_at, updated_at FROM legacy.topic_tags;

INSERT INTO public.media_images (id, owner_id, storage_key, content_type, size_bytes, width, height,
                                 expires_at, created_at, sha256)
SELECT i.id, i.owner_id, i.storage_key, i.content_type, i.size_bytes, i.width, i.height,
       i.expires_at, i.created_at, f.sha256
FROM legacy.media_images i JOIN import_files f USING (storage_key);

INSERT INTO public.audio_assets (id, user_id, language_code, provider_id, voice_id, speaking_rate,
    strategy_id, strategy_version, fingerprint_format_version, source_fingerprint, storage_key,
    content_type, byte_size, duration_ms, segments, created_at, sha256)
SELECT a.id, a.owner_id, 'zh-CN', 'azure', a.voice_id, a.speaking_rate,
       'zh-cn-legacy-v1', '1.0.0', 1, a.source_fingerprint, a.storage_key,
       a.content_type, a.size_bytes, a.duration_ms, a.segments, a.created_at, f.sha256
FROM legacy.audio_assets a JOIN import_files f USING (storage_key);

INSERT INTO public.library_items (id, user_id, language_code, title, source_text, description,
    notes, difficulty, is_favorite, voice_id, speaking_rate, version, published_at,
    created_at, updated_at, active_audio_asset_id, cover_image_id)
SELECT i.id, i.user_id, 'zh-CN', i.title, i.text, i.description, i.notes,
       CASE WHEN m.id IS NOT NULL THEN m.difficulty ELSE lower(i.difficulty::text) END,
       false, i.voice_id, i.speaking_rate, i.version, i.published_at,
       i.created_at, i.updated_at, i.active_audio_asset_id, i.image_id
FROM legacy.library_items i LEFT JOIN import_difficulties m USING (id);

INSERT INTO public.working_revisions (id, user_id, item_id, base_audio_asset_id, source_text,
    voice_id, speaking_rate, version, created_at, updated_at)
SELECT r.id, i.user_id, r.item_id, r.base_audio_asset_id, r.text, r.voice_id, r.speaking_rate,
       r.version, r.created_at, r.updated_at
FROM legacy.working_revisions r JOIN legacy.library_items i ON i.id = r.item_id;

-- Retired targets and expired request/response bodies remain in the verified original.
-- Never enqueue legacy work or issue a replayable receipt for an old request.
CREATE TEMP VIEW import_generations AS
SELECT g.*, CASE g.target_type::text
        WHEN 'TEMP_PREVIEW' THEN 'generate_preview_audio'
        WHEN 'SAVED_DRAFT' THEN 'generate_draft_audio'
        WHEN 'WORKING_REVISION' THEN 'generate_revision_audio' END AS operation,
       coalesce(i.id, r.item_id) AS item_id, r.id AS revision_id
FROM legacy.audio_generations g
LEFT JOIN legacy.library_items i ON g.target_type::text = 'SAVED_DRAFT' AND i.id = g.target_id
LEFT JOIN legacy.working_revisions r ON g.target_type::text = 'WORKING_REVISION' AND r.id = g.target_id
WHERE i.id IS NOT NULL OR r.id IS NOT NULL OR (g.target_type::text = 'TEMP_PREVIEW' AND g.target_id IS NULL);

DO $$
BEGIN
    IF EXISTS (SELECT FROM legacy.audio_generations g WHERE g.audio_asset_id IS NOT NULL
               AND NOT EXISTS (SELECT FROM import_generations live WHERE live.id = g.id)) THEN
        RAISE EXCEPTION 'A recording belongs to a generation with a retired target';
    END IF;
    IF EXISTS (SELECT FROM legacy.audio_generations g WHERE g.target_type::text NOT IN
               ('TEMP_PREVIEW','SAVED_DRAFT','WORKING_REVISION')) THEN
        RAISE EXCEPTION 'Unknown legacy generation target';
    END IF;
END $$;

INSERT INTO public.idempotency_records (user_id, operation, key, request_hash, generation_id, created_at, expires_at)
SELECT owner_id, operation, idempotency_key, source_fingerprint, id, created_at, created_at
FROM import_generations;

INSERT INTO public.audio_generations (id, user_id, item_id, revision_id, operation, idempotency_key,
    language_code, provider_id, voice_id, speaking_rate, strategy_id, strategy_version,
    fingerprint_format_version, source_text, source_fingerprint, status, audio_asset_id, error_code,
    created_at, started_at, heartbeat_at, completed_at, expires_at)
SELECT id, owner_id, item_id, revision_id, operation, idempotency_key,
       'zh-CN', 'azure', voice_id, speaking_rate, 'zh-cn-legacy-v1', '1.0.0',
       1, text, source_fingerprint, status::text, audio_asset_id, error_code,
       created_at, started_at, heartbeat_at, completed_at,
       CASE WHEN operation = 'generate_preview_audio' THEN expires_at END
FROM import_generations ORDER BY created_at, id;

INSERT INTO public.item_topics (user_id, item_id, topic_id)
SELECT i.user_id, t.item_id, t.tag_id FROM legacy.item_tags t JOIN legacy.library_items i ON i.id = t.item_id;

INSERT INTO public.vocabulary_entries (id, user_id, language_code, word, normalized_word_key, reading,
    reading_system, meaning, note, status, source_item_id, created_at, updated_at)
SELECT id, user_id, 'zh-CN', word, normalized_word, pinyin,
       CASE WHEN nullif(btrim(pinyin), '') IS NOT NULL THEN 'pinyin' END,
       meaning, note, CASE WHEN is_acquired THEN 'ACQUIRED' ELSE 'LEARNING' END,
       source_item_id, created_at, updated_at FROM legacy.vocabulary_items;

INSERT INTO public.vocabulary_references (user_id, language_code, vocabulary_entry_id, library_item_id,
    added_at, manual_linked, auto_linked)
SELECT v.user_id, 'zh-CN', v.id, r.library_item_id, r.added_at,
       r.manual_linked OR v.source_item_id IS NOT DISTINCT FROM r.library_item_id, r.auto_linked
FROM legacy.vocabulary_references r JOIN legacy.vocabulary_items v ON v.id = r.vocabulary_item_id;
INSERT INTO public.vocabulary_references (user_id, language_code, vocabulary_entry_id, library_item_id,
    added_at, manual_linked, auto_linked)
SELECT user_id, 'zh-CN', id, source_item_id, created_at, true, false FROM legacy.vocabulary_items
WHERE source_item_id IS NOT NULL ON CONFLICT (vocabulary_entry_id, library_item_id) DO NOTHING;

INSERT INTO public.vocabulary_topics (user_id, vocabulary_entry_id, topic_id)
SELECT v.user_id, v.id, t.tag_id FROM legacy.vocabulary_tags t JOIN legacy.vocabulary_items v ON v.id = t.vocabulary_item_id;
