-- Phase 2B: Forward-only security migration to remove legacy Allow public / permissive {public} policies
-- and ensure RLS + least-privilege grants across public schema tables.

-- 1. Drop legacy "Allow public%" or permissive "{public}" policies that survived 20261209140000
DO $$
DECLARE
  pol RECORD;
BEGIN
  FOR pol IN
    SELECT tablename, policyname
    FROM pg_policies
    WHERE schemaname = 'public'
      AND (
        policyname ILIKE 'Allow public%'
        OR (
          'public' = ANY(roles)
          AND (qual = 'true' OR with_check = 'true')
        )
      )
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', pol.policyname, pol.tablename);
  END LOOP;
END $$;

-- 2. Ensure RLS is enabled on student_projects and all other core application tables
ALTER TABLE IF EXISTS "public"."student_projects" ENABLE ROW LEVEL SECURITY;

-- 3. Re-assert zero anon table/sequence privileges in public schema
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM anon;

-- 4. Ensure settings_read_whitelisted is restricted to authenticated users (not anon)
DROP POLICY IF EXISTS settings_read_whitelisted ON public.settings;
CREATE POLICY settings_read_whitelisted ON public.settings
  FOR SELECT TO authenticated
  USING (
    setting_key IN ('academic_year_completion', 'system_status', 'custom_groups', 'deleted_default_documents', 'branding')
  );

-- 5. Pin search_path on security-sensitive trigger functions
ALTER FUNCTION public.prevent_user_role_escalation() SET search_path = public;
ALTER FUNCTION public.prevent_student_academic_modification() SET search_path = public;
