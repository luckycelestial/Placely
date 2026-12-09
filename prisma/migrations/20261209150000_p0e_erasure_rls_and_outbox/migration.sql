-- Forward-only hardening migration for P0-E-H:
-- 1. Partial unique index preventing duplicate active erasure requests per user
-- 2. Durable outbox table for post-commit external erasure operations (Drive delete, Auth ban)
-- 3. Strict least-privilege RLS policies and grants on user_consents, erasure_requests, and erasure_external_operations

-- 1. Enforce at most one active erasure request per user at the database level
CREATE UNIQUE INDEX IF NOT EXISTS "erasure_requests_one_active_per_user_idx"
  ON "public"."erasure_requests"("user_id")
  WHERE "status" IN ('pending', 'under_review', 'approved', 'completing');

-- 2. Durable outbox for external erasure side effects
CREATE TABLE IF NOT EXISTS "public"."erasure_external_operations" (
  "id" UUID NOT NULL,
  "erasure_request_id" UUID NOT NULL,
  "operation_type" TEXT NOT NULL,
  "target_ref" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'pending',
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "max_attempts" INTEGER NOT NULL DEFAULT 5,
  "last_attempt_at" TIMESTAMP(3),
  "next_retry_at" TIMESTAMP(3),
  "last_error" TEXT,
  "resolved_by_user_id" UUID,
  "resolution_notes" TEXT,
  "completed_at" TIMESTAMP(3),
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "erasure_external_operations_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "erasure_external_operations_erasure_request_id_fkey"
    FOREIGN KEY ("erasure_request_id") REFERENCES "public"."erasure_requests"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "erasure_external_ops_req_type_target_key"
  ON "public"."erasure_external_operations"("erasure_request_id", "operation_type", "target_ref");

CREATE INDEX IF NOT EXISTS "erasure_external_operations_status_next_retry_at_idx"
  ON "public"."erasure_external_operations"("status", "next_retry_at");

-- 3. Tighten RLS & grants on user_consents (students: SELECT own only; writes via server RPC/Prisma only)
ALTER TABLE "public"."user_consents" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE "public"."user_consents" FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE "public"."user_consents" TO authenticated;
GRANT ALL ON TABLE "public"."user_consents" TO service_role;

DROP POLICY IF EXISTS user_consents_own_or_admin ON public.user_consents;
DROP POLICY IF EXISTS user_consents_select_own_or_staff ON public.user_consents;
CREATE POLICY user_consents_select_own_or_staff ON public.user_consents
  FOR SELECT TO authenticated
  USING (
    auth.uid() = user_id
    OR EXISTS (
      SELECT 1 FROM public.users u
      WHERE u.id = auth.uid() AND u.role IN ('admin', 'staff')
    )
  );

-- 4. Tighten RLS & grants on erasure_requests (students: SELECT own only; staff/admin: SELECT/UPDATE only)
ALTER TABLE "public"."erasure_requests" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE "public"."erasure_requests" FROM PUBLIC, anon, authenticated;
GRANT SELECT, UPDATE ON TABLE "public"."erasure_requests" TO authenticated;
GRANT ALL ON TABLE "public"."erasure_requests" TO service_role;

DROP POLICY IF EXISTS erasure_requests_own_or_admin ON public.erasure_requests;
DROP POLICY IF EXISTS erasure_requests_select_own_or_staff ON public.erasure_requests;
DROP POLICY IF EXISTS erasure_requests_update_staff_only ON public.erasure_requests;

CREATE POLICY erasure_requests_select_own_or_staff ON public.erasure_requests
  FOR SELECT TO authenticated
  USING (
    auth.uid() = user_id
    OR EXISTS (
      SELECT 1 FROM public.users u
      WHERE u.id = auth.uid() AND u.role IN ('admin', 'staff')
    )
  );

CREATE POLICY erasure_requests_update_staff_only ON public.erasure_requests
  FOR UPDATE TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.users u
      WHERE u.id = auth.uid() AND u.role IN ('admin', 'staff')
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.users u
      WHERE u.id = auth.uid() AND u.role IN ('admin', 'staff')
    )
  );

-- 5. RLS & grants on erasure_external_operations (staff/admin & service_role only; zero student/anon access)
ALTER TABLE "public"."erasure_external_operations" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE "public"."erasure_external_operations" FROM PUBLIC, anon, authenticated;
GRANT SELECT, UPDATE ON TABLE "public"."erasure_external_operations" TO authenticated;
GRANT ALL ON TABLE "public"."erasure_external_operations" TO service_role;

DROP POLICY IF EXISTS erasure_external_ops_staff_only ON public.erasure_external_operations;
CREATE POLICY erasure_external_ops_staff_only ON public.erasure_external_operations
  FOR ALL TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.users u
      WHERE u.id = auth.uid() AND u.role IN ('admin', 'staff')
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.users u
      WHERE u.id = auth.uid() AND u.role IN ('admin', 'staff')
    )
  );
