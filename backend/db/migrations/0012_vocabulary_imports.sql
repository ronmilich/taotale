-- Permanent confirmation receipt and durable admission of new-word sync work.
-- Historical created IDs survive subsequent vocabulary edits and deletion.
CREATE TABLE public.vocabulary_import_executions (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id uuid NOT NULL REFERENCES public.users (id),
    language_code text NOT NULL REFERENCES public.learning_languages (code),
    idempotency_key uuid NOT NULL,
    intent_hash text NOT NULL CHECK (intent_hash ~ '^[0-9a-f]{64}$'),
    created_ids uuid[] NOT NULL CHECK (array_position(created_ids, NULL) IS NULL),
    updated_count integer NOT NULL CHECK (updated_count BETWEEN 0 AND 500),
    skipped_count integer NOT NULL CHECK (skipped_count BETWEEN 0 AND 499),
    created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    sync_state text NOT NULL CHECK (sync_state IN ('NOT_REQUIRED', 'PENDING', 'PROCESSING', 'COMPLETED', 'FAILED')),
    UNIQUE (user_id, idempotency_key),
    CHECK (cardinality(created_ids) + updated_count BETWEEN 1 AND 500 - skipped_count),
    CHECK ((cardinality(created_ids) = 0) = (sync_state = 'NOT_REQUIRED'))
);

CREATE INDEX vocabulary_import_pending ON public.vocabulary_import_executions (created_at, id)
    WHERE sync_state = 'PENDING';

CREATE FUNCTION public.reject_import_receipt_update() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    RAISE EXCEPTION 'Vocabulary import receipts are immutable';
END;
$$;
CREATE TRIGGER vocabulary_import_immutable BEFORE UPDATE OF
    id, user_id, language_code, idempotency_key, intent_hash, created_ids, updated_count, skipped_count, created_at
    ON public.vocabulary_import_executions FOR EACH ROW EXECUTE FUNCTION public.reject_import_receipt_update();
