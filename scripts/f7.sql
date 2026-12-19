-- Run only inside the fresh mock project created by quality.py.
\set ON_ERROR_STOP on
BEGIN;
DO $$ BEGIN
    IF (SELECT count(*) FROM library_items) <> 4 OR
       (SELECT count(*) FROM audio_assets WHERE provider_id='mock') <> 4 OR
       EXISTS (SELECT FROM vocabulary_entries) OR (SELECT count(*) FROM topics) <> 8 THEN
        RAISE EXCEPTION 'Expected four published mock templates and a fresh catalog';
    END IF;
END $$;
CREATE TEMP TABLE templates AS SELECT i.*, row_number() OVER
    (PARTITION BY language_code ORDER BY length(source_text)) AS variant FROM library_items i;
CREATE TEMP TABLE expanded AS
SELECT n, gen_random_uuid() item, gen_random_uuid() asset, gen_random_uuid() job,
       gen_random_uuid() receipt, t.id template
FROM generate_series(1,1096) n JOIN templates t ON
    t.language_code=CASE WHEN n%2=0 THEN 'zh-CN' ELSE 'ko-KR' END AND t.variant=1+(n/2)%2;

INSERT INTO audio_assets (id,user_id,language_code,provider_id,voice_id,speaking_rate,strategy_id,strategy_version,
    fingerprint_format_version,source_fingerprint,storage_key,content_type,byte_size,duration_ms,segments,created_at,sha256)
SELECT e.asset,a.user_id,a.language_code,a.provider_id,a.voice_id,a.speaking_rate,a.strategy_id,a.strategy_version,
    a.fingerprint_format_version,a.source_fingerprint,'audio/'||e.asset||'.mp3',a.content_type,a.byte_size,
    a.duration_ms,a.segments,a.created_at,a.sha256
FROM expanded e JOIN templates t ON t.id=e.template JOIN audio_assets a ON a.id=t.active_audio_asset_id WHERE e.n<=996;

INSERT INTO library_items (id,user_id,language_code,title,source_text,description,difficulty,is_favorite,notes,
    voice_id,speaking_rate,version,published_at,created_at,updated_at,active_audio_asset_id,cover_image_id,reading_status)
SELECT e.item,t.user_id,t.language_code,t.title||' · '||e.n,t.source_text,t.description,
    (ARRAY['beginner','intermediate','advanced',NULL])[1+(e.n/2)%4],e.n%7=0,t.notes,t.voice_id,t.speaking_rate,1,
    CASE WHEN e.n<=996 THEN t.published_at END,t.created_at-e.n*interval '1 minute',t.updated_at-e.n*interval '1 minute',
    CASE WHEN e.n<=996 THEN e.asset END,CASE WHEN e.n%3<>0 THEN t.cover_image_id END,
    CASE WHEN e.n<=996 THEN 'new' END
FROM expanded e JOIN templates t ON t.id=e.template;

INSERT INTO idempotency_records (user_id,operation,key,request_hash,generation_id,created_at,expires_at)
SELECT i.user_id,'generate_draft_audio',e.receipt,a.source_fingerprint,e.job,i.created_at,i.created_at
FROM expanded e JOIN library_items i ON i.id=e.item JOIN audio_assets a ON a.id=e.asset;
INSERT INTO audio_generations (id,user_id,item_id,operation,idempotency_key,language_code,provider_id,voice_id,
    speaking_rate,strategy_id,strategy_version,fingerprint_format_version,source_text,source_fingerprint,status,
    audio_asset_id,created_at,completed_at)
SELECT e.job,i.user_id,e.item,'generate_draft_audio',e.receipt,i.language_code,a.provider_id,a.voice_id,
    a.speaking_rate,a.strategy_id,a.strategy_version,a.fingerprint_format_version,i.source_text,a.source_fingerprint,
    'READY',e.asset,i.created_at,i.created_at FROM expanded e JOIN library_items i ON i.id=e.item JOIN audio_assets a ON a.id=e.asset;

INSERT INTO topics (id,user_id,name,name_key,light_background,light_text,dark_background,dark_text)
SELECT gen_random_uuid(),u.id,'Reading group '||n,'reading group '||n,'#E7EAFE','#444D9E','#31385C','#DCE0FF'
FROM users u CROSS JOIN generate_series(1,92) n;
CREATE TEMP TABLE numbered_topics AS SELECT id, row_number() OVER (ORDER BY name_key)-1 n FROM topics;
CREATE TEMP TABLE articles AS SELECT id, user_id, language_code,
    row_number() OVER (PARTITION BY language_code ORDER BY created_at,id)-1 n FROM library_items WHERE published_at IS NOT NULL;
INSERT INTO item_topics SELECT i.user_id,i.id,t.id FROM
    (SELECT *,row_number() OVER (ORDER BY created_at,id) n FROM library_items) i JOIN numbered_topics t ON t.n=i.n%100;
CREATE TEMP TABLE words AS SELECT s.n,gen_random_uuid() id,a.user_id,a.language_code,a.id source,
    CASE WHEN a.language_code='zh-CN' THEN '茶馆' ELSE '찻집' END||' '||s.n word
FROM generate_series(0,9999) s(n) JOIN articles a ON a.n=(s.n/2)%500
    AND a.language_code=CASE WHEN s.n%2=0 THEN 'zh-CN' ELSE 'ko-KR' END;
INSERT INTO vocabulary_entries (id,user_id,language_code,word,normalized_word_key,reading,meaning,status,source_item_id)
SELECT id,user_id,language_code,word,word,CASE WHEN language_code='zh-CN' THEN 'cháguǎn' END,'Tea house',
    CASE WHEN n%3=0 THEN 'ACQUIRED' ELSE 'LEARNING' END,source FROM words;
INSERT INTO vocabulary_references (user_id,language_code,vocabulary_entry_id,library_item_id,manual_linked)
SELECT user_id,language_code,id,source,true FROM words;
INSERT INTO vocabulary_topics SELECT w.user_id,w.id,t.id FROM words w JOIN numbered_topics t ON t.n=w.n%100;
-- Deliberately tie creation times. Keep the four Reader templates standalone.
INSERT INTO library_series(user_id,language_code,title,is_favorite,created_at)
SELECT DISTINCT user_id,language_code,'F7 Series '||n,n%3=0,
    CASE WHEN n=20 THEN now() ELSE now()-interval '2 days' END
FROM templates CROSS JOIN generate_series(1,20) n;
WITH numbered AS (
    SELECT id,language_code,row_number() OVER (PARTITION BY language_code ORDER BY created_at,id)-1 n
    FROM library_items
)
UPDATE library_items i SET series_id=s.id, series_position=b.n%10+1,
    reading_status=CASE WHEN i.published_at IS NOT NULL
        THEN (ARRAY['new','in_progress','completed'])[1+b.n%3] END
FROM numbered b JOIN library_series s ON s.language_code=b.language_code AND s.title='F7 Series '||(1+b.n/10)
WHERE i.id=b.id;
COMMIT;
ANALYZE;
-- Used by the generator to give every immutable pin its own real file key.
SELECT a.storage_key, 'audio/'||e.asset||'.mp3' FROM expanded e JOIN templates t ON t.id=e.template
JOIN audio_assets a ON a.id=t.active_audio_asset_id WHERE e.n<=996 ORDER BY e.n;
