-- Synthetic Series states for disposable schema 15+ and dump/restore tests.
BEGIN;
DO $$
DECLARE
    owner_id uuid;
    parent_id uuid;
    fixture record;
BEGIN
    IF current_database() <> 'taotale_test' THEN
        RAISE EXCEPTION 'Series fixture requires disposable taotale_test';
    END IF;
    SELECT id INTO STRICT owner_id FROM public.users WHERE singleton;
    FOR fixture IN
        SELECT * FROM (VALUES
            ('Empty', 'zh-CN', ARRAY[]::text[]),
            ('Drafts', 'ko-KR', ARRAY[NULL]::text[]),
            ('New', 'zh-CN', ARRAY['new']),
            ('Mixed', 'zh-CN', ARRAY['completed', NULL, 'in_progress', 'new']),
            ('Complete', 'ko-KR', ARRAY['completed', NULL])
        ) AS examples(title, language_code, states)
    LOOP
        INSERT INTO public.library_series (user_id, language_code, title)
        VALUES (owner_id, fixture.language_code, fixture.title)
        RETURNING id INTO parent_id;
        INSERT INTO public.series_topics (series_id, topic_id)
        SELECT parent_id, id FROM public.topics WHERE user_id = owner_id AND system_key = 'history';
        INSERT INTO public.library_items
            (user_id, language_code, title, source_text, series_id, series_position, published_at, reading_status)
        SELECT owner_id, fixture.language_code, fixture.title || ' ' || position,
               CASE WHEN fixture.language_code = 'zh-CN' THEN '茶。' ELSE '차.' END,
               parent_id, position, CASE WHEN state IS NOT NULL THEN now() END, state
        FROM unnest(fixture.states) WITH ORDINALITY AS chapters(state, position);
    END LOOP;
END $$;
COMMIT;
