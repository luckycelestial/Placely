-- Forward-only, non-destructive migration for Google Drive storage metadata & folder cache
-- Safe for both fresh databases and existing deployed databases.

-- 1. Student.driveFolderId
ALTER TABLE "public"."students"
  ADD COLUMN IF NOT EXISTS "drive_folder_id" TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS "students_drive_folder_id_key"
  ON "public"."students"("drive_folder_id");

-- 2. StudentDocument Google Drive metadata columns & indexes
ALTER TABLE "public"."student_documents"
  ADD COLUMN IF NOT EXISTS "drive_file_id" TEXT,
  ADD COLUMN IF NOT EXISTS "parent_folder_id" TEXT,
  ADD COLUMN IF NOT EXISTS "original_filename" TEXT,
  ADD COLUMN IF NOT EXISTS "mime_type" TEXT,
  ADD COLUMN IF NOT EXISTS "file_size" INTEGER,
  ADD COLUMN IF NOT EXISTS "category" TEXT,
  ADD COLUMN IF NOT EXISTS "uploaded_by_user_id" UUID,
  ADD COLUMN IF NOT EXISTS "storage_provider" TEXT NOT NULL DEFAULT 'google_drive',
  ADD COLUMN IF NOT EXISTS "migration_status" TEXT NOT NULL DEFAULT 'none';

CREATE UNIQUE INDEX IF NOT EXISTS "student_documents_drive_file_id_key"
  ON "public"."student_documents"("drive_file_id");

CREATE INDEX IF NOT EXISTS "student_documents_student_id_idx"
  ON "public"."student_documents"("student_id");

CREATE INDEX IF NOT EXISTS "student_documents_parent_folder_id_idx"
  ON "public"."student_documents"("parent_folder_id");

-- 3. DriveFolderCache table
CREATE TABLE IF NOT EXISTS "public"."drive_folder_cache" (
  "id" UUID NOT NULL,
  "parent_folder_id" TEXT NOT NULL,
  "folder_name" TEXT NOT NULL,
  "drive_folder_id" TEXT NOT NULL,
  "level" TEXT NOT NULL,
  "scope_key" TEXT,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "drive_folder_cache_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "drive_folder_cache_drive_folder_id_key"
  ON "public"."drive_folder_cache"("drive_folder_id");

CREATE UNIQUE INDEX IF NOT EXISTS "drive_folder_cache_parent_folder_id_folder_name_key"
  ON "public"."drive_folder_cache"("parent_folder_id", "folder_name");

CREATE INDEX IF NOT EXISTS "drive_folder_cache_scope_key_idx"
  ON "public"."drive_folder_cache"("scope_key");

-- 4. Row Level Security & Grants for drive_folder_cache
ALTER TABLE "public"."drive_folder_cache" ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE "public"."drive_folder_cache" FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "public"."drive_folder_cache" TO authenticated, service_role;

DROP POLICY IF EXISTS admin_drive_folder_cache_all ON public.drive_folder_cache;
CREATE POLICY admin_drive_folder_cache_all
  ON "public"."drive_folder_cache"
  FOR ALL
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());
