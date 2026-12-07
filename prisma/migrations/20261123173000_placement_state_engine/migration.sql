-- AlterTable
ALTER TABLE "application_timeline" ADD COLUMN IF NOT EXISTS "actor_id" UUID,
ADD COLUMN IF NOT EXISTS "from_stage" TEXT,
ADD COLUMN IF NOT EXISTS "from_status" TEXT,
ADD COLUMN IF NOT EXISTS "to_stage" TEXT,
ADD COLUMN IF NOT EXISTS "to_status" TEXT;

-- AlterTable
ALTER TABLE "offers" ADD COLUMN IF NOT EXISTS "application_id" UUID;

-- CreateIndex
CREATE INDEX IF NOT EXISTS "offers_application_id_idx" ON "offers"("application_id");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "offers_student_id_drive_id_key" ON "offers"("student_id", "drive_id");

-- AddForeignKey
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'offers_application_id_fkey'
  ) THEN
    ALTER TABLE "offers" ADD CONSTRAINT "offers_application_id_fkey" FOREIGN KEY ("application_id") REFERENCES "applications"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;
