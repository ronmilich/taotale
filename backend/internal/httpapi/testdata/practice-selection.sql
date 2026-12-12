-- Run on the integration test's reserved connection. Temporary identities also
-- identify exactly which rows to remove after the HTTP requests have finished.
CREATE TEMP TABLE selection_words (n integer PRIMARY KEY, id uuid DEFAULT gen_random_uuid());
INSERT INTO selection_words(n) SELECT generate_series(1,9);
INSERT INTO vocabulary_entries(id,user_id,language_code,word,normalized_word_key,meaning,status)
SELECT w.id,u.id,CASE WHEN n=6 THEN 'ko-KR' ELSE 'zh-CN' END,
       CASE WHEN n=9 THEN U&'\3000' ELSE w.id::text END,w.id::text,
       CASE WHEN n=5 THEN U&'\00A0\3000' WHEN n=8 THEN NULL ELSE 'meaning' END,
       CASE WHEN n IN (3,4) THEN 'ACQUIRED' ELSE 'LEARNING' END
FROM selection_words w CROSS JOIN users u WHERE u.singleton;

CREATE TEMP TABLE selection_items(n integer PRIMARY KEY,id uuid DEFAULT gen_random_uuid());
INSERT INTO selection_items(n) VALUES(1),(2);
INSERT INTO library_items(id,user_id,language_code,title)
SELECT i.id,u.id,'zh-CN','M10 fixture' FROM selection_items i CROSS JOIN users u WHERE u.singleton;
-- 1 overlaps both groups, 2 matches the second member of each group only.
-- 3 matches only Topics, 4 only Library, 7 neither.
INSERT INTO vocabulary_topics(user_id,vocabulary_entry_id,topic_id)
SELECT t.user_id,w.id,t.id FROM selection_words w CROSS JOIN topics t
WHERE (w.n IN (1,3) AND t.system_key IN ('history','science')) OR (w.n=2 AND t.system_key='science');
INSERT INTO vocabulary_references(user_id,language_code,vocabulary_entry_id,library_item_id,manual_linked)
SELECT u.id,'zh-CN',w.id,i.id,true FROM users u CROSS JOIN selection_words w CROSS JOIN selection_items i
WHERE u.singleton AND (w.n IN (1,4) OR (w.n=2 AND i.n=2));

CREATE TEMP TABLE selection_session AS SELECT gen_random_uuid() AS id;
CREATE TEMP TABLE selection_cards AS
SELECT n,gen_random_uuid() AS id,gen_random_uuid() AS attempt,
       CASE WHEN n=2 THEN 'ACTIVE_RECALL' ELSE 'RECOGNITION' END AS direction
FROM selection_words WHERE n IN (1,2,3,4);
INSERT INTO practice_sessions(id,user_id,language_code,start_intent_hash,workflow,direction,requested_size,initial_size,
                              status,current_card_id,current_attempt_id,phase,attempt_kind)
SELECT s.id,u.id,'zh-CN',repeat('f',64),'CUSTOM','MIXED','ALL',4,'PAUSED',c.id,c.attempt,'REVEALED','INITIAL'
FROM selection_session s,users u,selection_cards c WHERE u.singleton AND c.n=4;
INSERT INTO practice_session_cards(id,session_id,vocabulary_entry_id,direction,initial_ordinal,content_revision,word,meaning,pending_kind)
SELECT c.id,s.id,w.id,c.direction,c.n-1,1,w.id::text,'meaning',
       CASE c.n WHEN 2 THEN 'RETRY_1' WHEN 4 THEN 'INITIAL' END
FROM selection_session s,selection_cards c JOIN selection_words w USING(n);

-- Both occurrences of 01:30 on New York's fall-back day. A corrected first
-- rating, an unrated reveal, and an Again on a retry must not add introductions.
INSERT INTO review_events(attempt_id,session_id,session_card_id,user_id,language_code,sequence,kind,reviewed_at,
    local_day,timezone_name,word,meaning,content_revision,original_rating,effective_rating,original_mutation_key,after_memory)
SELECT c.attempt,s.id,c.id,u.id,'zh-CN',n,'INITIAL',
       CASE n WHEN 1 THEN timestamptz '2026-11-01 05:30Z' ELSE timestamptz '2026-11-01 06:30Z' END,
       date '2026-11-01','America/New_York',w.id::text,'meaning',1,'AGAIN','AGAIN',gen_random_uuid(),'{}'
FROM selection_session s,users u,selection_cards c JOIN selection_words w USING(n) WHERE u.singleton AND n<=3;
UPDATE review_events e SET effective_rating=NULL,corrections=jsonb_build_array(
    jsonb_build_object('mutationKey',gen_random_uuid(),'at',now(),'rating',NULL))
FROM selection_cards c WHERE c.n=3 AND e.attempt_id=c.attempt;
INSERT INTO review_events(attempt_id,session_id,session_card_id,user_id,language_code,sequence,kind,reviewed_at,
    local_day,timezone_name,previous_review_at,previous_due_at,word,meaning,content_revision,
    original_rating,effective_rating,original_mutation_key,before_memory,after_memory)
SELECT gen_random_uuid(),e.session_id,e.session_card_id,e.user_id,e.language_code,5,'RETRY_1',reviewed_at,
       local_day,timezone_name,reviewed_at,reviewed_at+interval '24 hours',word,meaning,1,'AGAIN','AGAIN',gen_random_uuid(),'{}','{}'
FROM review_events e JOIN selection_cards c ON c.attempt=e.attempt_id WHERE c.n=1;

INSERT INTO practice_cards(vocabulary_entry_id,direction,user_id,language_code,stability,difficulty,algorithm,
    parameter_set,policy,last_review_at,interval_days,due_at)
SELECT w.id,c.direction,u.id,'zh-CN',1,5,'FSRS-6','fsrs-6-published-defaults-21-v1','taotale-fsrs6-v1',
       e.reviewed_at,1,e.reviewed_at+interval '24 hours'
FROM selection_words w JOIN selection_cards c USING(n) JOIN review_events e ON e.attempt_id=c.attempt,
     users u WHERE u.singleton AND e.effective_rating IS NOT NULL AND e.kind='INITIAL';
