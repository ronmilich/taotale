-- Run once after Schema.Prepare on a fresh disposable taotale_test database.
-- Fixed IDs let migration and import tests compare the same rows before/after.
BEGIN;
DO $$
DECLARE
    owner_id uuid;
    entry_id constant uuid := '00000000-0000-4000-8000-000000000201';
    item_id constant uuid := '00000000-0000-4000-8000-000000000204';
    history_id uuid;
BEGIN
    IF current_database() <> 'taotale_test' THEN
        RAISE EXCEPTION 'Q2 fixture requires disposable taotale_test';
    END IF;
    SELECT id INTO STRICT owner_id FROM public.users WHERE singleton;
    SELECT id INTO STRICT history_id FROM public.topics WHERE user_id = owner_id AND system_key = 'history';
    INSERT INTO public.library_items (id, user_id, language_code, title, source_text, published_at, reading_status)
    VALUES (item_id, owner_id, 'zh-CN', 'Q2 fixture', '财政与赋税', now(), 'new');
    INSERT INTO public.vocabulary_entries
        (id, user_id, language_code, word, normalized_word_key, reading, meaning, note, status)
    VALUES
        (entry_id, owner_id, 'zh-CN', '财政', '财政', 'cái zhèng', 'public finance', 'existing note', 'ACQUIRED'),
        ('00000000-0000-4000-8000-000000000202', owner_id, 'ko-KR', '财政', '财政', NULL, 'cross-language fixture', NULL, 'LEARNING'),
        ('00000000-0000-4000-8000-000000000203', owner_id, 'zh-CN', '赋税', '赋税', NULL, NULL, NULL, 'LEARNING');
    INSERT INTO public.vocabulary_references
        (user_id, language_code, vocabulary_entry_id, library_item_id, manual_linked, auto_linked)
    VALUES (owner_id, 'zh-CN', entry_id, item_id, true, true);
    INSERT INTO public.vocabulary_topics (user_id, vocabulary_entry_id, topic_id)
    VALUES (owner_id, entry_id, history_id);
END $$;
COMMIT;
