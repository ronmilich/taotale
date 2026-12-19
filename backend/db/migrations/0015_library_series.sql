CREATE TABLE public.library_series (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id uuid NOT NULL REFERENCES public.users (id),
    language_code text NOT NULL REFERENCES public.learning_languages (code),
    title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 120 AND title ~ '[^[:space:]]'),
    description text CHECK (char_length(description) <= 1000),
    cover_image_id uuid,
    is_favorite boolean NOT NULL DEFAULT false,
    version integer NOT NULL DEFAULT 1 CHECK (version > 0),
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (id, user_id, language_code),
    FOREIGN KEY (user_id, cover_image_id) REFERENCES public.media_images (owner_id, id)
);

CREATE INDEX library_series_recent ON public.library_series (user_id, language_code, created_at DESC, id DESC);
CREATE INDEX library_series_cover ON public.library_series (cover_image_id) WHERE cover_image_id IS NOT NULL;

CREATE TABLE public.series_topics (
    series_id uuid NOT NULL REFERENCES public.library_series (id) ON DELETE CASCADE,
    topic_id uuid NOT NULL REFERENCES public.topics (id) ON DELETE CASCADE,
    PRIMARY KEY (series_id, topic_id)
);
CREATE INDEX series_topics_usage ON public.series_topics (topic_id, series_id);

ALTER TABLE public.library_items
    ADD COLUMN series_id uuid,
    ADD COLUMN series_position integer,
    ADD COLUMN reading_status text;

-- Publication is authoritative even if the current recording is unavailable.
UPDATE public.library_items SET reading_status = 'new' WHERE published_at IS NOT NULL;

ALTER TABLE public.library_items
    ADD CONSTRAINT library_items_series_fk FOREIGN KEY (series_id, user_id, language_code)
        REFERENCES public.library_series (id, user_id, language_code) ON DELETE RESTRICT,
    ADD CONSTRAINT library_items_series_membership_check CHECK (
        (series_id IS NULL AND series_position IS NULL)
        OR (series_id IS NOT NULL AND series_position IS NOT NULL AND series_position > 0)
    ),
    ADD CONSTRAINT library_items_series_position_key UNIQUE (series_id, series_position)
        DEFERRABLE INITIALLY IMMEDIATE,
    ADD CONSTRAINT library_items_reading_status_check CHECK (
        (published_at IS NULL AND reading_status IS NULL)
        OR (published_at IS NOT NULL AND reading_status IS NOT NULL
            AND reading_status IN ('new', 'in_progress', 'completed'))
    );
