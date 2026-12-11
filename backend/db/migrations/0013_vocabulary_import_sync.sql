ALTER TABLE public.vocabulary_import_executions
    ADD COLUMN sync_after_item_id uuid,
    ADD COLUMN sync_failed_attempts integer NOT NULL DEFAULT 0 CHECK (sync_failed_attempts BETWEEN 0 AND 3),
    ADD COLUMN sync_error_code text CHECK (sync_error_code IN ('MATCHING_UNSUPPORTED', 'SYNC_FAILED')),
    ADD COLUMN sync_processed_words integer CHECK (sync_processed_words BETWEEN 0 AND cardinality(created_ids)),
    ADD COLUMN sync_matching_items bigint NOT NULL DEFAULT 0 CHECK (sync_matching_items >= 0),
    ADD COLUMN sync_created_references bigint NOT NULL DEFAULT 0 CHECK (sync_created_references >= 0),
    ADD CHECK (sync_error_code IS NULL OR sync_state = 'FAILED'),
    ADD CHECK (sync_processed_words IS NULL OR sync_state = 'COMPLETED');

DROP INDEX public.vocabulary_import_pending;
CREATE INDEX vocabulary_import_pending ON public.vocabulary_import_executions (created_at, id)
    WHERE sync_state IN ('PENDING', 'PROCESSING');
