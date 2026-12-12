-- Transaction-local identities let this fixture coexist with the suite's catalog.
CREATE TEMP TABLE scale_words ON COMMIT DROP AS
SELECT n,gen_random_uuid() AS id FROM generate_series(1,10000) AS n;
INSERT INTO vocabulary_entries(id,user_id,language_code,word,normalized_word_key,meaning,status)
SELECT w.id,u.id,'zh-CN',w.id::text,w.id::text,'meaning',
       CASE WHEN n<=10 THEN 'ACQUIRED' ELSE 'LEARNING' END FROM scale_words w, users u WHERE u.singleton;
CREATE TEMP TABLE scale_item ON COMMIT DROP AS SELECT gen_random_uuid() AS id;
INSERT INTO library_items(id,user_id,language_code) SELECT i.id,u.id,'zh-CN' FROM scale_item i,users u WHERE u.singleton;
INSERT INTO vocabulary_references(user_id,language_code,vocabulary_entry_id,library_item_id,manual_linked)
SELECT u.id,'zh-CN',w.id,i.id,true FROM scale_words w,scale_item i,users u WHERE u.singleton;

-- Twenty first effective ratings in one Custom session. On the 25-hour fall-back
-- day, all twenty can already be due while today's automatic allowance is zero.
CREATE TEMP TABLE scale_session ON COMMIT DROP AS SELECT gen_random_uuid() AS id;
INSERT INTO practice_sessions(id,user_id,language_code,start_intent_hash,workflow,direction,
    requested_size,initial_size,status,ended_at)
SELECT s.id,u.id,'zh-CN',repeat('0',64),'CUSTOM','MIXED','30',20,'COMPLETED',timestamptz '2026-11-01 04:15Z'
FROM scale_session s,users u WHERE u.singleton;
INSERT INTO practice_session_cards(session_id,vocabulary_entry_id,direction,initial_ordinal,content_revision,word,meaning)
SELECT s.id,w.id,d.direction,(w.n-1)*2+d.offset_n,1,w.id::text,'meaning'
FROM scale_session s,scale_words w,(VALUES ('RECOGNITION',0),('ACTIVE_RECALL',1)) AS d(direction,offset_n)
WHERE w.n<=10;
INSERT INTO review_events(attempt_id,session_id,session_card_id,user_id,language_code,sequence,kind,reviewed_at,
    local_day,timezone_name,word,meaning,content_revision,original_rating,effective_rating,original_mutation_key,after_memory)
SELECT gen_random_uuid(),s.id,c.id,u.id,'zh-CN',c.initial_ordinal+1,'INITIAL',timestamptz '2026-11-01 04:15Z',
       date '2026-11-01','America/New_York',c.word,c.meaning,1,'GOOD','GOOD',gen_random_uuid(),'{}'
FROM scale_session s JOIN practice_session_cards c ON c.session_id=s.id,users u WHERE u.singleton;
INSERT INTO practice_cards(vocabulary_entry_id,direction,user_id,language_code,stability,difficulty,algorithm,
    parameter_set,policy,last_review_at,interval_days,due_at)
SELECT c.vocabulary_entry_id,c.direction,e.user_id,e.language_code,1,5,'FSRS-6','fsrs-6-published-defaults-21-v1',
       'taotale-fsrs6-v1',e.reviewed_at,1,e.reviewed_at+interval '24 hours'
FROM scale_session s JOIN review_events e ON e.session_id=s.id JOIN practice_session_cards c ON c.id=e.session_card_id;
