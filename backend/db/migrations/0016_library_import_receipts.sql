-- Extend the result variants from 0006. Expiry disables replay but never frees the key.
ALTER TABLE public.idempotency_records
    DROP CONSTRAINT idempotency_records_check,
    ADD COLUMN standalone_items_created integer CHECK (standalone_items_created >= 0),
    ADD COLUMN series_created integer CHECK (series_created >= 0),
    ADD COLUMN chapters_created integer CHECK (chapters_created >= 0),
    ADD COLUMN topics_created integer CHECK (topics_created >= 0),
    ADD CONSTRAINT idempotency_result_check CHECK (
        CASE WHEN operation = 'import_library' THEN
            num_nonnulls(generation_id, published_item_id, publication_error) = 0
            AND num_nonnulls(standalone_items_created, series_created, chapters_created, topics_created) = 4
        ELSE
            num_nonnulls(standalone_items_created, series_created, chapters_created, topics_created) = 0
            AND CASE WHEN operation = 'publish_preview' THEN
                generation_id IS NULL AND num_nonnulls(published_item_id, publication_error) = 1
            ELSE
                generation_id IS NOT NULL AND published_item_id IS NULL AND publication_error IS NULL
            END
        END
    );
