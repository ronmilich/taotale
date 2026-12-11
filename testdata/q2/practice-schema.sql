-- Exercise revision 14 on a migrated disposable database. Leave no fixture rows.
BEGIN;
DO $$
DECLARE
    owner_id uuid;
    word_id uuid := gen_random_uuid();
    korean_id uuid := gen_random_uuid();
    sid uuid := gen_random_uuid();
    card_id uuid := gen_random_uuid();
    attempt uuid := gen_random_uuid();
    receipt_key uuid := gen_random_uuid();
BEGIN
    SELECT id INTO STRICT owner_id FROM users WHERE singleton;
    INSERT INTO vocabulary_entries (id,user_id,language_code,word,normalized_word_key,meaning)
      SELECT id,owner_id,lang,id::text,id::text,'meaning'
      FROM (VALUES (word_id,'zh-CN'),(korean_id,'ko-KR')) w(id,lang);
    UPDATE vocabulary_entries SET status='ACQUIRED', note='note', reading='reading', meaning=meaning WHERE id=word_id;
    IF (SELECT content_revision <> 1 FROM vocabulary_entries WHERE id=word_id) THEN
        RAISE EXCEPTION 'Metadata changed the content revision';
    END IF;
    UPDATE vocabulary_entries SET meaning=NULL WHERE id=word_id;
    UPDATE vocabulary_entries SET meaning='new meaning',word='display spelling' WHERE id=word_id;
    IF (SELECT content_revision <> 3 FROM vocabulary_entries WHERE id=word_id) THEN
        RAISE EXCEPTION 'Content changes did not advance the revision';
    END IF;
    INSERT INTO practice_sessions (id,user_id,language_code,start_intent_hash,workflow,direction,
        requested_size,initial_size,status,current_card_id,current_attempt_id,phase,attempt_kind)
      VALUES (sid,owner_id,'zh-CN',repeat('a',64),'CUSTOM','MIXED','ALL',1,'ACTIVE',card_id,attempt,'PROMPT','INITIAL');
    BEGIN
        INSERT INTO practice_sessions SELECT (jsonb_populate_record(NULL::practice_sessions,
            to_jsonb(s) || jsonb_build_object('id',gen_random_uuid(),'language_code','ko-KR','status','PAUSED'))).*
            FROM practice_sessions s WHERE id=sid;
        RAISE EXCEPTION 'Second unfinished session admitted';
    EXCEPTION WHEN unique_violation THEN NULL;
    END;
    BEGIN
        INSERT INTO practice_session_cards (id,session_id,vocabulary_entry_id,direction,initial_ordinal,
            content_revision,word,meaning)
          VALUES (card_id,sid,korean_id,'RECOGNITION',0,1,korean_id::text,'meaning');
        RAISE EXCEPTION 'Cross-language selection admitted';
    EXCEPTION WHEN check_violation THEN NULL;
    END;
    INSERT INTO practice_session_cards (id,session_id,vocabulary_entry_id,direction,initial_ordinal,
        content_revision,word,meaning,reading,pending_kind)
      VALUES (card_id,sid,word_id,'RECOGNITION',0,3,'display spelling','new meaning','reading','INITIAL');
    SET CONSTRAINTS ALL IMMEDIATE;
    BEGIN
        UPDATE practice_sessions SET controller_token=gen_random_uuid(),version=version+1 WHERE id=sid;
        RAISE EXCEPTION 'Rotated controller without advancing epoch';
    EXCEPTION WHEN check_violation THEN NULL;
    END;
    UPDATE practice_sessions SET controller_token=gen_random_uuid(),version=version+1,controller_epoch=controller_epoch+1 WHERE id=sid;
    IF EXISTS (SELECT 1 FROM practice_cards WHERE vocabulary_entry_id=word_id) THEN
        RAISE EXCEPTION 'Admission created memory';
    END IF;
    INSERT INTO practice_cards (vocabulary_entry_id,direction,user_id,language_code,stability,difficulty,
        algorithm,parameter_set,policy,last_review_at,interval_days,due_at)
      VALUES (word_id,'RECOGNITION',owner_id,'zh-CN',2,5,'FSRS-6','test','test',now(),2,now()+interval '48 hours');
    INSERT INTO review_events (attempt_id,session_id,session_card_id,user_id,language_code,sequence,kind,
        reviewed_at,local_day,timezone_name,word,meaning,content_revision,original_rating,effective_rating,
        original_mutation_key,after_memory)
      VALUES (attempt,sid,card_id,owner_id,'zh-CN',1,'INITIAL',now(),(now() AT TIME ZONE 'UTC')::date,'UTC',
        'display spelling','new meaning',3,'GOOD','GOOD',receipt_key,'{"stability":2}');
    UPDATE review_events SET effective_rating=NULL, corrections=jsonb_build_array(jsonb_build_object(
        'mutationKey',gen_random_uuid(),'at',now(),'rating',NULL)) WHERE attempt_id=attempt;
    BEGIN
        UPDATE review_events SET original_rating='HARD' WHERE attempt_id=attempt;
        RAISE EXCEPTION 'Overwrote the original assessment';
    EXCEPTION WHEN check_violation THEN NULL;
    END;
    INSERT INTO practice_mutations (user_id,key,session_id,operation,attempt_id,intent_hash,applied_version,applied_controller_epoch,expires_at)
      VALUES (owner_id,receipt_key,sid,'RATE',attempt,repeat('b',64),2,2,now()+interval '168 hours');
    UPDATE practice_sessions SET status='COMPLETED',ended_at=now(),current_card_id=NULL,current_attempt_id=NULL,
        phase=NULL,attempt_kind=NULL,version=version+1 WHERE id=sid;
    BEGIN
        UPDATE practice_sessions SET undo_attempt_id=attempt,undo_checkpoint='{}',version=version+1 WHERE id=sid;
        RAISE EXCEPTION 'Reopened a closed final Undo window';
    EXCEPTION WHEN check_violation THEN NULL;
    END;
    DELETE FROM practice_mutations WHERE key=receipt_key;
    BEGIN
        UPDATE practice_sessions SET version=1 WHERE id=sid;
        RAISE EXCEPTION 'Restored stale session version after receipt deletion';
    EXCEPTION WHEN check_violation THEN NULL;
    END;
    DELETE FROM vocabulary_entries WHERE id=word_id;
    IF EXISTS (SELECT 1 FROM practice_cards WHERE vocabulary_entry_id=word_id)
       OR NOT EXISTS (SELECT 1 FROM review_events e JOIN practice_session_cards sc ON sc.id=e.session_card_id
            WHERE e.attempt_id=attempt AND sc.vocabulary_entry_id=word_id AND e.original_rating='GOOD'
              AND e.effective_rating IS NULL AND jsonb_array_length(e.corrections)=1) THEN
        RAISE EXCEPTION 'Incorrect live memory or history after vocabulary deletion';
    END IF;
END $$;
ROLLBACK;
