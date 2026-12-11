-- A display spelling or meaning change invalidates the learning content, even
-- when the normalized identity is unchanged. Applies to CRUD and import alike.
ALTER TABLE public.vocabulary_entries ADD COLUMN content_revision bigint NOT NULL DEFAULT 1 CHECK (content_revision > 0);
CREATE FUNCTION public.set_vocabulary_content_revision() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    NEW.content_revision := OLD.content_revision;
    IF (OLD.word, OLD.meaning) IS DISTINCT FROM (NEW.word, NEW.meaning) THEN
        NEW.content_revision := OLD.content_revision + 1;
    END IF;
    RETURN NEW;
END $$;
CREATE TRIGGER vocabulary_content_revision BEFORE UPDATE ON public.vocabulary_entries
    FOR EACH ROW EXECUTE FUNCTION public.set_vocabulary_content_revision();

CREATE TABLE public.practice_cards (
    vocabulary_entry_id uuid NOT NULL,
    direction text NOT NULL CHECK (direction IN ('RECOGNITION','ACTIVE_RECALL')),
    user_id uuid NOT NULL,
    language_code text NOT NULL,
    stability double precision NOT NULL CHECK (stability BETWEEN 0.001 AND 36500),
    difficulty double precision NOT NULL CHECK (difficulty BETWEEN 1 AND 10),
    algorithm text NOT NULL,
    parameter_set text NOT NULL,
    policy text NOT NULL,
    last_review_at timestamptz NOT NULL CHECK (isfinite(last_review_at)),
    interval_days integer NOT NULL CHECK (interval_days BETWEEN 1 AND 36500),
    due_at timestamptz NOT NULL CHECK (due_at - last_review_at = interval_days * interval '24 hours'),
    version bigint NOT NULL DEFAULT 1 CHECK (version > 0),
    PRIMARY KEY (vocabulary_entry_id, direction),
    FOREIGN KEY (user_id, language_code, vocabulary_entry_id)
        REFERENCES public.vocabulary_entries (user_id, language_code, id) ON DELETE CASCADE
);
CREATE INDEX practice_cards_due ON public.practice_cards (user_id, language_code, due_at);

CREATE TABLE public.practice_sessions (
    id uuid PRIMARY KEY, -- durable client-issued start identity
    user_id uuid NOT NULL REFERENCES public.users (id),
    language_code text NOT NULL REFERENCES public.learning_languages (code),
    start_intent_hash text NOT NULL CHECK (start_intent_hash ~ '^[0-9a-f]{64}$'),
    workflow text NOT NULL CHECK (workflow IN ('DAILY_REVIEW','CUSTOM')),
    direction text NOT NULL CHECK (direction IN ('RECOGNITION','ACTIVE_RECALL','MIXED')),
    requested_size text NOT NULL CHECK (requested_size IN ('10','30','50','100','ALL')),
    filters jsonb NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(filters) = 'object'),
    initial_size integer NOT NULL CHECK (initial_size > 0 AND initial_size <= coalesce(nullif(requested_size,'ALL')::integer, initial_size)),
    status text NOT NULL CHECK (status IN ('ACTIVE','PAUSED','COMPLETED','ENDED_EARLY')),
    version bigint NOT NULL DEFAULT 1 CHECK (version > 0),
    controller_epoch bigint NOT NULL DEFAULT 1 CHECK (controller_epoch > 0),
    controller_token uuid NOT NULL DEFAULT gen_random_uuid(),
    current_card_id uuid,
    current_attempt_id uuid,
    phase text CHECK (phase IN ('PROMPT','REVEALED')),
    attempt_kind text CHECK (attempt_kind IN ('INITIAL','RETRY_1','RETRY_2')),
    next_sequence bigint NOT NULL DEFAULT 1 CHECK (next_sequence > 0),
    undo_attempt_id uuid,
    undo_checkpoint jsonb CHECK (jsonb_typeof(undo_checkpoint) = 'object'),
    created_at timestamptz NOT NULL DEFAULT now(),
    ended_at timestamptz,
    UNIQUE (user_id, language_code, id),
    UNIQUE (user_id, id),
    CHECK ((status IN ('ACTIVE','PAUSED')) = (ended_at IS NULL)),
    CHECK ((current_attempt_id IS NOT NULL) = (ended_at IS NULL)),
    CHECK ((current_card_id IS NULL) = (current_attempt_id IS NULL)),
    CHECK ((phase IS NULL) = (current_attempt_id IS NULL)),
    CHECK ((attempt_kind IS NULL) = (current_attempt_id IS NULL)),
    CHECK ((undo_attempt_id IS NULL) = (undo_checkpoint IS NULL)),
    CHECK (status <> 'ENDED_EARLY' OR undo_attempt_id IS NULL)
);
CREATE UNIQUE INDEX practice_one_unfinished ON public.practice_sessions (user_id) WHERE ended_at IS NULL;
CREATE UNIQUE INDEX practice_one_undo ON public.practice_sessions (user_id) WHERE undo_attempt_id IS NOT NULL;

CREATE FUNCTION public.guard_practice_session_update() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF (NEW.id,NEW.user_id,NEW.language_code,NEW.start_intent_hash,NEW.workflow,NEW.direction,
        NEW.requested_size,NEW.filters,NEW.initial_size,NEW.created_at) IS DISTINCT FROM
       (OLD.id,OLD.user_id,OLD.language_code,OLD.start_intent_hash,OLD.workflow,OLD.direction,
        OLD.requested_size,OLD.filters,OLD.initial_size,OLD.created_at)
       OR NEW.version <> OLD.version + 1 OR NEW.next_sequence < OLD.next_sequence
       OR (OLD.status = 'ENDED_EARLY' AND NEW.status <> OLD.status)
       OR (OLD.status = 'COMPLETED' AND NEW.undo_attempt_id IS NOT NULL
           AND NEW.undo_attempt_id IS DISTINCT FROM OLD.undo_attempt_id)
       OR (OLD.status = 'COMPLETED' AND NEW.status <> OLD.status AND
           (OLD.undo_attempt_id IS NULL OR NEW.status <> 'ACTIVE' OR NEW.undo_attempt_id IS NOT NULL OR
            NEW.current_attempt_id IS DISTINCT FROM OLD.undo_attempt_id OR NEW.phase IS DISTINCT FROM 'REVEALED'))
       OR NEW.controller_epoch <> OLD.controller_epoch + (NEW.controller_token <> OLD.controller_token)::int THEN
        RAISE EXCEPTION 'Invalid practice session transition' USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
END $$;
CREATE TRIGGER practice_session_fence BEFORE UPDATE ON public.practice_sessions
    FOR EACH ROW EXECUTE FUNCTION public.guard_practice_session_update();

-- Historical vocabulary identity deliberately survives deletion and recreation.
CREATE TABLE public.practice_session_cards (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    session_id uuid NOT NULL REFERENCES public.practice_sessions (id),
    vocabulary_entry_id uuid NOT NULL,
    direction text NOT NULL CHECK (direction IN ('RECOGNITION','ACTIVE_RECALL')),
    initial_ordinal integer NOT NULL CHECK (initial_ordinal >= 0),
    content_revision bigint NOT NULL CHECK (content_revision > 0),
    word text NOT NULL,
    meaning text NOT NULL,
    reading text,
    pending_kind text CHECK (pending_kind IN ('INITIAL','RETRY_1','RETRY_2')),
    last_exposure_sequence bigint CHECK (last_exposure_sequence > 0),
    exclusion_reason text CHECK (exclusion_reason IN ('CONTENT_CHANGED','DELETED')),
    excluded_kind text CHECK (excluded_kind IN ('INITIAL','RETRY_1','RETRY_2')),
    CHECK ((excluded_kind IS NULL) = (exclusion_reason IS NULL)),
    CHECK (exclusion_reason IS NULL OR pending_kind IS NULL),
    UNIQUE (session_id, id),
    UNIQUE (session_id, vocabulary_entry_id, direction),
    UNIQUE (session_id, initial_ordinal)
);
CREATE INDEX practice_card_history ON public.practice_session_cards (vocabulary_entry_id, direction, session_id);
CREATE FUNCTION public.guard_practice_selection() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF TG_OP = 'INSERT' THEN
        PERFORM 1 FROM public.practice_sessions s
            JOIN public.vocabulary_entries v ON (v.user_id,v.language_code) = (s.user_id,s.language_code)
            WHERE s.id = NEW.session_id AND v.id = NEW.vocabulary_entry_id
              AND v.content_revision = NEW.content_revision AND NEW.initial_ordinal < s.initial_size
              AND (v.word,v.meaning,v.reading) IS NOT DISTINCT FROM (NEW.word,NEW.meaning,NEW.reading)
              AND (s.direction = 'MIXED' OR s.direction = NEW.direction)
            FOR SHARE OF v;
        IF NOT FOUND THEN
            RAISE EXCEPTION 'Invalid practice selection' USING ERRCODE = '23514';
        END IF;
    ELSIF (NEW.id,NEW.session_id,NEW.vocabulary_entry_id,NEW.direction,NEW.initial_ordinal,NEW.content_revision,
           NEW.word,NEW.meaning,NEW.reading) IS DISTINCT FROM
          (OLD.id,OLD.session_id,OLD.vocabulary_entry_id,OLD.direction,OLD.initial_ordinal,OLD.content_revision,
           OLD.word,OLD.meaning,OLD.reading) THEN
        RAISE EXCEPTION 'Practice selection identity is immutable' USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
END $$;
CREATE TRIGGER practice_selection_identity BEFORE INSERT OR UPDATE ON public.practice_session_cards
    FOR EACH ROW EXECUTE FUNCTION public.guard_practice_selection();
CREATE INDEX practice_queue ON public.practice_session_cards (session_id, pending_kind, initial_ordinal)
    WHERE pending_kind IS NOT NULL;
ALTER TABLE public.practice_sessions ADD FOREIGN KEY (id, current_card_id)
    REFERENCES public.practice_session_cards (session_id, id) DEFERRABLE INITIALLY DEFERRED;

CREATE TABLE public.review_events (
    attempt_id uuid PRIMARY KEY,
    session_id uuid NOT NULL,
    session_card_id uuid NOT NULL,
    user_id uuid NOT NULL,
    language_code text NOT NULL,
    sequence bigint NOT NULL CHECK (sequence > 0),
    kind text NOT NULL CHECK (kind IN ('INITIAL','RETRY_1','RETRY_2')),
    reviewed_at timestamptz NOT NULL,
    local_day date NOT NULL,
    timezone_name text NOT NULL,
    previous_review_at timestamptz,
    previous_due_at timestamptz,
    word text NOT NULL,
    meaning text NOT NULL,
    reading text,
    content_revision bigint NOT NULL CHECK (content_revision > 0),
    original_rating text NOT NULL CHECK (original_rating IN ('AGAIN','HARD','GOOD','EASY')),
    original_mutation_key uuid NOT NULL,
    effective_rating text CHECK (effective_rating IN ('AGAIN','HARD','GOOD','EASY')),
    corrections jsonb NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(corrections) = 'array'),
    before_memory jsonb CHECK (jsonb_typeof(before_memory) = 'object'),
    after_memory jsonb NOT NULL CHECK (jsonb_typeof(after_memory) = 'object'),
    CHECK ((previous_review_at IS NULL) = (previous_due_at IS NULL)),
    CHECK ((previous_review_at IS NULL) = (before_memory IS NULL)),
    CHECK (previous_review_at <= reviewed_at),
    UNIQUE (session_id, sequence),
    UNIQUE (session_id, attempt_id),
    UNIQUE (session_card_id, kind),
    FOREIGN KEY (session_id, session_card_id) REFERENCES public.practice_session_cards (session_id, id),
    FOREIGN KEY (user_id, language_code, session_id) REFERENCES public.practice_sessions (user_id, language_code, id)
);
ALTER TABLE public.practice_sessions ADD FOREIGN KEY (id, undo_attempt_id)
    REFERENCES public.review_events (session_id, attempt_id) DEFERRABLE INITIALLY DEFERRED;
CREATE INDEX practice_effective_reviews ON public.review_events (user_id, language_code, reviewed_at)
    WHERE effective_rating IS NOT NULL;
CREATE INDEX practice_introductions ON public.review_events (user_id, language_code, local_day)
    WHERE effective_rating IS NOT NULL AND previous_review_at IS NULL;
CREATE INDEX practice_initial_failures ON public.review_events (session_card_id)
    WHERE kind = 'INITIAL' AND effective_rating = 'AGAIN';

CREATE FUNCTION public.guard_practice_correction() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    revision jsonb := NEW.corrections -> -1;
BEGIN
    IF TG_OP = 'INSERT' THEN
        IF NEW.effective_rating IS DISTINCT FROM NEW.original_rating OR NEW.corrections <> '[]'::jsonb THEN
            RAISE EXCEPTION 'First assessment must be effective' USING ERRCODE = '23514';
        END IF;
        RETURN NEW;
    END IF;
    IF (to_jsonb(NEW) - ARRAY['effective_rating','corrections','after_memory']) IS DISTINCT FROM
       (to_jsonb(OLD) - ARRAY['effective_rating','corrections','after_memory'])
       OR jsonb_array_length(NEW.corrections) <> jsonb_array_length(OLD.corrections) + 1
       OR (NEW.corrections - -1) <> OLD.corrections
       OR jsonb_typeof(revision) IS DISTINCT FROM 'object'
       OR NOT (revision ?& ARRAY['mutationKey','at','rating'])
       OR jsonb_typeof(revision->'mutationKey') IS DISTINCT FROM 'string'
       OR jsonb_typeof(revision->'at') IS DISTINCT FROM 'string'
       OR (revision->>'rating') IS DISTINCT FROM NEW.effective_rating
       OR (OLD.effective_rating IS NULL) = (NEW.effective_rating IS NULL) THEN
        RAISE EXCEPTION 'Practice correction must append to the original attempt' USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
END $$;
CREATE TRIGGER practice_review_lineage BEFORE INSERT OR UPDATE ON public.review_events
    FOR EACH ROW EXECUTE FUNCTION public.guard_practice_correction();

CREATE TABLE public.practice_mutations (
    user_id uuid NOT NULL,
    key uuid NOT NULL,
    session_id uuid NOT NULL,
    operation text NOT NULL CHECK (operation IN ('START','REVEAL','RATE','UNDO','PAUSE','RESUME','END','TAKEOVER','CLOSE_RESULTS')),
    attempt_id uuid,
    intent_hash text NOT NULL CHECK (intent_hash ~ '^[0-9a-f]{64}$'),
    applied_version bigint NOT NULL CHECK (applied_version > 0),
    applied_controller_epoch bigint NOT NULL CHECK (applied_controller_epoch > 0),
    created_at timestamptz NOT NULL DEFAULT now(),
    expires_at timestamptz NOT NULL DEFAULT (now() + interval '168 hours')
        CHECK (isfinite(created_at) AND expires_at = created_at + interval '168 hours'),
    PRIMARY KEY (user_id, key),
    FOREIGN KEY (user_id, session_id) REFERENCES public.practice_sessions (user_id, id)
);
CREATE INDEX practice_receipt_expiry ON public.practice_mutations (expires_at);
