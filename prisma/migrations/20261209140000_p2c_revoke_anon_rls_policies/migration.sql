-- P2-C Security Remediation: Remove any legacy anonymous RLS policies and revoke anon table grants

DO $$
DECLARE
  pol RECORD;
BEGIN
  FOR pol IN
    SELECT tablename, policyname
    FROM pg_policies
    WHERE schemaname = 'public'
      AND (
        'anon' = ANY(roles)
        OR policyname ILIKE 'dev_anon%'
        OR policyname ILIKE 'Allow anon%'
      )
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', pol.policyname, pol.tablename);
  END LOOP;
END $$;

REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM anon;

ALTER TABLE IF EXISTS "public"."drive_folder_cache" ENABLE ROW LEVEL SECURITY;
