-- Synthetic Custom Mixed history for the opt-in AT-21 results check.
-- 50 completed sessions, all 20,000 directions once per day for each session.
CREATE TEMP TABLE words AS SELECT gen_random_uuid() AS id, n FROM generate_series(1,10000) n;
INSERT INTO vocabulary_entries (id,user_id,language_code,word,normalized_word_key,meaning)
SELECT w.id,u.id,'zh-CN',w.id::text,w.id::text,'meaning '||w.n FROM words w, users u WHERE u.singleton;
CREATE TEMP TABLE sessions AS
SELECT gen_random_uuid() AS id,n,timestamptz '2026-01-01 00:00Z'+n*interval '24 hours' AS instant
FROM generate_series(1,50) n;
INSERT INTO practice_sessions (id,user_id,language_code,start_intent_hash,workflow,direction,requested_size,
    initial_size,status,next_sequence,created_at,ended_at)
SELECT s.id,u.id,'zh-CN',repeat('e',64),'CUSTOM','MIXED','ALL',20000,'COMPLETED',20001,s.instant,s.instant
FROM sessions s, users u WHERE u.singleton;
INSERT INTO practice_session_cards (session_id,vocabulary_entry_id,direction,initial_ordinal,content_revision,word,meaning,last_exposure_sequence)
SELECT s.id,w.id,d.direction,(w.n-1)*2+d.idx,1,w.id::text,'meaning '||w.n,(w.n-1)*2+d.idx+1
FROM sessions s,words w,(VALUES ('ACTIVE_RECALL',0),('RECOGNITION',1)) AS d(direction,idx);
CREATE TEMP TABLE checkpoints AS
SELECT n,id,instant,jsonb_build_object('algorithm','FSRS-6','parameterSet','fsrs-6-published-defaults-21-v1',
    'policy','taotale-fsrs6-v1','stability',1,'difficulty',5,'lastReview',instant,
    'intervalDays',1,'due',instant+interval '24 hours') AS memory FROM sessions;
INSERT INTO review_events (attempt_id,session_id,session_card_id,user_id,language_code,sequence,kind,
    reviewed_at,local_day,timezone_name,previous_review_at,previous_due_at,word,meaning,content_revision,
    original_rating,effective_rating,original_mutation_key,before_memory,after_memory)
SELECT gen_random_uuid(),s.id,c.id,u.id,'zh-CN',c.initial_ordinal+1,'INITIAL',s.instant,
    (s.instant AT TIME ZONE 'UTC')::date,'UTC',p.instant,p.instant+interval '24 hours',c.word,c.meaning,1,
    'HARD','HARD',gen_random_uuid(),p.memory,s.memory
FROM checkpoints s LEFT JOIN checkpoints p ON p.n=s.n-1
JOIN practice_session_cards c ON c.session_id=s.id CROSS JOIN users u WHERE u.singleton;
INSERT INTO practice_cards(vocabulary_entry_id,direction,user_id,language_code,stability,difficulty,
    algorithm,parameter_set,policy,last_review_at,interval_days,due_at)
SELECT c.vocabulary_entry_id,c.direction,u.id,'zh-CN',1,5,'FSRS-6','fsrs-6-published-defaults-21-v1',
    'taotale-fsrs6-v1',s.instant,1,s.instant+interval '24 hours'
FROM sessions s JOIN practice_session_cards c ON c.session_id=s.id CROSS JOIN users u WHERE s.n=50 AND u.singleton;
ANALYZE practice_sessions;
ANALYZE practice_session_cards;
ANALYZE review_events;
ANALYZE practice_cards;
