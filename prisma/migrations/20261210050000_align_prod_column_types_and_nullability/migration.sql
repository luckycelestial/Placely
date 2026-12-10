-- Align legacy production column types and nullability with prisma/schema.prisma
-- Safe no-op on fresh databases already created from migrations.

DO $$
BEGIN
  -- 1. offers.package_ctc: text (e.g. '32 LPA') -> DECIMAL(6,2) NOT NULL
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'offers' AND column_name = 'package_ctc'
      AND data_type IN ('text', 'character varying')
  ) THEN
    UPDATE public.offers
    SET package_ctc = COALESCE(NULLIF(regexp_replace(package_ctc, '[^0-9.]', '', 'g'), ''), '0');

    ALTER TABLE public.offers
      ALTER COLUMN package_ctc TYPE DECIMAL(6,2) USING package_ctc::numeric(6,2),
      ALTER COLUMN package_ctc SET NOT NULL;
  END IF;

  -- 2. student_profiles.specializations: text[] -> jsonb
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'student_profiles' AND column_name = 'specializations'
      AND data_type = 'ARRAY'
  ) THEN
    ALTER TABLE public.student_profiles
      ALTER COLUMN specializations DROP DEFAULT;

    ALTER TABLE public.student_profiles
      ALTER COLUMN specializations TYPE jsonb
      USING CASE WHEN specializations IS NULL THEN NULL ELSE to_jsonb(specializations) END;
  END IF;

  -- 3. notices.content: backfill NULLs from legacy body column and enforce NOT NULL
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'notices' AND column_name = 'content'
      AND is_nullable = 'YES'
  ) THEN
    IF EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'notices' AND column_name = 'body'
    ) THEN
      EXECUTE 'UPDATE public.notices SET content = COALESCE(body, '''') WHERE content IS NULL';
    ELSE
      UPDATE public.notices SET content = '' WHERE content IS NULL;
    END IF;

    ALTER TABLE public.notices ALTER COLUMN content SET NOT NULL;
  END IF;

  -- 4. events.event_type: backfill NULLs from legacy type column and enforce NOT NULL
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'events' AND column_name = 'event_type'
      AND is_nullable = 'YES'
  ) THEN
    IF EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'events' AND column_name = 'type'
    ) THEN
      EXECUTE 'UPDATE public.events SET event_type = COALESCE(NULLIF(type, ''''), ''general'') WHERE event_type IS NULL';
    ELSE
      UPDATE public.events SET event_type = 'general' WHERE event_type IS NULL;
    END IF;

    ALTER TABLE public.events ALTER COLUMN event_type SET NOT NULL;
  END IF;

  -- 5. events.start_at: backfill NULLs from legacy event_date + start_time and enforce NOT NULL
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'events' AND column_name = 'start_at'
      AND is_nullable = 'YES'
  ) THEN
    IF EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'events' AND column_name = 'event_date'
    ) AND EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'events' AND column_name = 'start_time'
    ) THEN
      EXECUTE 'UPDATE public.events SET start_at = COALESCE(start_at, (event_date + start_time)::timestamp, created_at::timestamp, now()::timestamp) WHERE start_at IS NULL';
    ELSE
      UPDATE public.events SET start_at = COALESCE(start_at, created_at::timestamp, now()::timestamp) WHERE start_at IS NULL;
    END IF;

    ALTER TABLE public.events ALTER COLUMN start_at SET NOT NULL;
  END IF;
END $$;
