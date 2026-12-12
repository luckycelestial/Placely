-- Enable pg_trgm in the Supabase-standard extensions schema
CREATE SCHEMA IF NOT EXISTS "extensions";
CREATE EXTENSION IF NOT EXISTS "pg_trgm" WITH SCHEMA "extensions";
GRANT USAGE ON SCHEMA "extensions" TO postgres, anon, authenticated, service_role;

-- Trigram GIN indexes for existing ILIKE '%...%' search queries
CREATE INDEX IF NOT EXISTS "students_name_trgm_idx"
  ON "public"."students" USING GIN ("name" extensions.gin_trgm_ops);

CREATE INDEX IF NOT EXISTS "students_register_number_trgm_idx"
  ON "public"."students" USING GIN ("register_number" extensions.gin_trgm_ops);

CREATE INDEX IF NOT EXISTS "students_roll_number_trgm_idx"
  ON "public"."students" USING GIN ("roll_number" extensions.gin_trgm_ops);

CREATE INDEX IF NOT EXISTS "companies_name_trgm_idx"
  ON "public"."companies" USING GIN ("name" extensions.gin_trgm_ops);

CREATE INDEX IF NOT EXISTS "job_drives_title_trgm_idx"
  ON "public"."job_drives" USING GIN ("title" extensions.gin_trgm_ops);

CREATE INDEX IF NOT EXISTS "job_drives_role_title_trgm_idx"
  ON "public"."job_drives" USING GIN ("role_title" extensions.gin_trgm_ops);

-- JSONB GIN index matching Prisma's `@>` operator for specializations array_contains
CREATE INDEX IF NOT EXISTS "student_profiles_specializations_gin_idx"
  ON "public"."student_profiles" USING GIN ("specializations" jsonb_path_ops);

-- B-tree index accelerating upload-complete ticketJti audit_logs lookup by (entity_id, action)
CREATE INDEX IF NOT EXISTS "audit_logs_entity_id_action_idx"
  ON "public"."audit_logs"("entity_id", "action");

-- Partial B-tree index keeping active pending job claims minimal regardless of historical completed/failed rows
CREATE INDEX IF NOT EXISTS "background_jobs_pending_scheduled_for_partial_idx"
  ON "public"."background_jobs"("scheduled_for" ASC)
  WHERE "status" = 'pending';
