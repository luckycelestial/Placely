-- CreateTable: placement_forms
CREATE TABLE IF NOT EXISTS "public"."placement_forms" (
    "id" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "schema_version" INTEGER NOT NULL DEFAULT 1,
    "questions" JSONB NOT NULL DEFAULT '[]'::jsonb,
    "published_questions" JSONB,
    "target_type" TEXT NOT NULL DEFAULT 'ALL',
    "target_departments" JSONB,
    "target_years" JSONB,
    "target_student_ids" JSONB,
    "allow_view_own_response" BOOLEAN NOT NULL DEFAULT true,
    "deadline" TIMESTAMP(3),
    "created_by_user_id" UUID,
    "published_at" TIMESTAMP(3),
    "closed_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "deleted_at" TIMESTAMP(3),

    CONSTRAINT "placement_forms_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "placement_forms_status_check" CHECK ("status" IN ('DRAFT', 'PUBLISHED', 'CLOSED')),
    CONSTRAINT "placement_forms_target_type_check" CHECK ("target_type" IN ('ALL', 'TARGETED'))
);

-- CreateTable: form_responses
CREATE TABLE IF NOT EXISTS "public"."form_responses" (
    "id" UUID NOT NULL,
    "form_id" UUID NOT NULL,
    "student_id" UUID NOT NULL,
    "schema_version" INTEGER NOT NULL DEFAULT 1,
    "answers" JSONB NOT NULL,
    "submitted_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "form_responses_pkey" PRIMARY KEY ("id")
);

-- Indexes
CREATE INDEX IF NOT EXISTS "placement_forms_status_deadline_idx"
  ON "public"."placement_forms"("status", "deadline");

CREATE INDEX IF NOT EXISTS "placement_forms_deleted_at_status_created_at_idx"
  ON "public"."placement_forms"("deleted_at", "status", "created_at");

CREATE INDEX IF NOT EXISTS "placement_forms_created_by_user_id_idx"
  ON "public"."placement_forms"("created_by_user_id");

CREATE UNIQUE INDEX IF NOT EXISTS "form_responses_form_id_student_id_key"
  ON "public"."form_responses"("form_id", "student_id");

CREATE INDEX IF NOT EXISTS "form_responses_form_id_submitted_at_idx"
  ON "public"."form_responses"("form_id", "submitted_at");

CREATE INDEX IF NOT EXISTS "form_responses_student_id_submitted_at_idx"
  ON "public"."form_responses"("student_id", "submitted_at");

-- Foreign Keys
ALTER TABLE "public"."placement_forms"
  ADD CONSTRAINT "placement_forms_created_by_user_id_fkey"
  FOREIGN KEY ("created_by_user_id") REFERENCES "public"."users"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "public"."form_responses"
  ADD CONSTRAINT "form_responses_form_id_fkey"
  FOREIGN KEY ("form_id") REFERENCES "public"."placement_forms"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "public"."form_responses"
  ADD CONSTRAINT "form_responses_student_id_fkey"
  FOREIGN KEY ("student_id") REFERENCES "public"."students"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;

-- Row Level Security & Least-Privilege Grants
REVOKE ALL ON TABLE "public"."placement_forms" FROM anon;
REVOKE ALL ON TABLE "public"."form_responses" FROM anon;

ALTER TABLE "public"."placement_forms" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."form_responses" ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "service_role_all_placement_forms" ON "public"."placement_forms";
CREATE POLICY "service_role_all_placement_forms"
  ON "public"."placement_forms"
  AS PERMISSIVE FOR ALL TO service_role
  USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "admin_placement_forms_all" ON "public"."placement_forms";
CREATE POLICY "admin_placement_forms_all"
  ON "public"."placement_forms"
  AS PERMISSIVE FOR ALL TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "student_read_published_forms" ON "public"."placement_forms";
CREATE POLICY "student_read_published_forms"
  ON "public"."placement_forms"
  AS PERMISSIVE FOR SELECT TO authenticated
  USING (deleted_at IS NULL AND status IN ('PUBLISHED', 'CLOSED'));

DROP POLICY IF EXISTS "service_role_all_form_responses" ON "public"."form_responses";
CREATE POLICY "service_role_all_form_responses"
  ON "public"."form_responses"
  AS PERMISSIVE FOR ALL TO service_role
  USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "admin_form_responses_all" ON "public"."form_responses";
CREATE POLICY "admin_form_responses_all"
  ON "public"."form_responses"
  AS PERMISSIVE FOR ALL TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "student_select_own_form_responses" ON "public"."form_responses";
CREATE POLICY "student_select_own_form_responses"
  ON "public"."form_responses"
  AS PERMISSIVE FOR SELECT TO authenticated
  USING (student_id = public.get_current_student_id());

DROP POLICY IF EXISTS "student_insert_own_form_responses" ON "public"."form_responses";
CREATE POLICY "student_insert_own_form_responses"
  ON "public"."form_responses"
  AS PERMISSIVE FOR INSERT TO authenticated
  WITH CHECK (student_id = public.get_current_student_id());
