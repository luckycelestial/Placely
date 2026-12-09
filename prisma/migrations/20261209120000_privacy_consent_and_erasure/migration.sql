-- Forward-only migration for Privacy Consent and Student Data Erasure Requests

-- 1. UserConsent table
CREATE TABLE IF NOT EXISTS "public"."user_consents" (
  "id" UUID NOT NULL,
  "user_id" UUID NOT NULL,
  "policy_type" TEXT NOT NULL,
  "policy_version" TEXT NOT NULL,
  "consent_category" TEXT NOT NULL,
  "granted" BOOLEAN NOT NULL DEFAULT true,
  "accepted_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "revoked_at" TIMESTAMP(3),
  "user_agent" TEXT,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "user_consents_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "user_consents_user_id_fkey"
    FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "user_consents_user_id_policy_type_policy_version_key"
  ON "public"."user_consents"("user_id", "policy_type", "policy_version");

CREATE INDEX IF NOT EXISTS "user_consents_user_id_policy_type_idx"
  ON "public"."user_consents"("user_id", "policy_type");

-- 2. ErasureRequest table
CREATE TABLE IF NOT EXISTS "public"."erasure_requests" (
  "id" UUID NOT NULL,
  "user_id" UUID NOT NULL,
  "student_id" UUID,
  "status" TEXT NOT NULL DEFAULT 'pending',
  "reason" TEXT,
  "scope" TEXT NOT NULL DEFAULT 'personal_profile_and_documents',
  "requested_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "reviewed_by_user_id" UUID,
  "reviewed_at" TIMESTAMP(3),
  "review_notes" TEXT,
  "completed_at" TIMESTAMP(3),
  "retention_summary" JSONB,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "erasure_requests_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "erasure_requests_user_id_fkey"
    FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "erasure_requests_student_id_fkey"
    FOREIGN KEY ("student_id") REFERENCES "public"."students"("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "erasure_requests_user_id_status_idx"
  ON "public"."erasure_requests"("user_id", "status");

CREATE INDEX IF NOT EXISTS "erasure_requests_status_requested_at_idx"
  ON "public"."erasure_requests"("status", "requested_at");

-- 3. Row Level Security & Grants
ALTER TABLE "public"."user_consents" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."erasure_requests" ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE "public"."user_consents" FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "public"."user_consents" TO authenticated, service_role;

REVOKE ALL ON TABLE "public"."erasure_requests" FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "public"."erasure_requests" TO authenticated, service_role;

DROP POLICY IF EXISTS user_consents_own_or_admin ON public.user_consents;
CREATE POLICY user_consents_own_or_admin ON public.user_consents
  FOR ALL TO authenticated
  USING (
    auth.uid() = user_id
    OR EXISTS (
      SELECT 1 FROM public.users u
      WHERE u.id = auth.uid() AND u.role IN ('admin', 'staff')
    )
  )
  WITH CHECK (
    auth.uid() = user_id
    OR EXISTS (
      SELECT 1 FROM public.users u
      WHERE u.id = auth.uid() AND u.role IN ('admin', 'staff')
    )
  );

DROP POLICY IF EXISTS erasure_requests_own_or_admin ON public.erasure_requests;
CREATE POLICY erasure_requests_own_or_admin ON public.erasure_requests
  FOR ALL TO authenticated
  USING (
    auth.uid() = user_id
    OR EXISTS (
      SELECT 1 FROM public.users u
      WHERE u.id = auth.uid() AND u.role IN ('admin', 'staff')
    )
  )
  WITH CHECK (
    auth.uid() = user_id
    OR EXISTS (
      SELECT 1 FROM public.users u
      WHERE u.id = auth.uid() AND u.role IN ('admin', 'staff')
    )
  );
