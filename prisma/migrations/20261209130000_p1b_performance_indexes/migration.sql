-- P1-B: Targeted composite and partial indexes for Placely hot-path queries

-- Students
CREATE INDEX IF NOT EXISTS "students_user_id_idx"
  ON "public"."students"("user_id");

CREATE INDEX IF NOT EXISTS "students_deleted_at_department_year_placement_status_idx"
  ON "public"."students"("deleted_at", "department", "year", "placement_status");

-- Student Profiles & Projects
CREATE INDEX IF NOT EXISTS "student_profiles_student_id_idx"
  ON "public"."student_profiles"("student_id");

CREATE INDEX IF NOT EXISTS "student_projects_student_id_idx"
  ON "public"."student_projects"("student_id");

-- Student Documents
CREATE INDEX IF NOT EXISTS "student_documents_student_id_category_idx"
  ON "public"."student_documents"("student_id", "category");

CREATE INDEX IF NOT EXISTS "student_documents_verification_status_created_at_idx"
  ON "public"."student_documents"("verification_status", "created_at");

-- Job Drives (including partial index for active non-deleted drives)
CREATE INDEX IF NOT EXISTS "job_drives_status_application_end_idx"
  ON "public"."job_drives"("status", "application_end");

CREATE INDEX IF NOT EXISTS "job_drives_company_id_idx"
  ON "public"."job_drives"("company_id");

CREATE INDEX IF NOT EXISTS "job_drives_deleted_at_status_created_at_idx"
  ON "public"."job_drives"("deleted_at", "status", "created_at");

CREATE INDEX IF NOT EXISTS "job_drives_active_status_end_partial_idx"
  ON "public"."job_drives"("status", "application_end")
  WHERE "deleted_at" IS NULL;

-- Applications (including partial index for active non-deleted applications)
CREATE INDEX IF NOT EXISTS "applications_drive_id_status_applied_at_idx"
  ON "public"."applications"("drive_id", "status", "applied_at");

CREATE INDEX IF NOT EXISTS "applications_student_id_applied_at_idx"
  ON "public"."applications"("student_id", "applied_at");

CREATE INDEX IF NOT EXISTS "applications_deleted_at_status_idx"
  ON "public"."applications"("deleted_at", "status");

CREATE INDEX IF NOT EXISTS "applications_active_drive_status_applied_partial_idx"
  ON "public"."applications"("drive_id", "status", "applied_at" DESC)
  WHERE "deleted_at" IS NULL;

-- Application Timeline
CREATE INDEX IF NOT EXISTS "application_timeline_application_id_event_at_idx"
  ON "public"."application_timeline"("application_id", "event_at");

-- Offers
CREATE INDEX IF NOT EXISTS "offers_student_id_acceptance_status_idx"
  ON "public"."offers"("student_id", "acceptance_status");

CREATE INDEX IF NOT EXISTS "offers_offer_status_created_at_idx"
  ON "public"."offers"("offer_status", "created_at");

-- Notifications
CREATE INDEX IF NOT EXISTS "notifications_user_id_is_read_created_at_idx"
  ON "public"."notifications"("user_id", "is_read", "created_at");

-- Audit Logs
CREATE INDEX IF NOT EXISTS "audit_logs_actor_user_id_created_at_idx"
  ON "public"."audit_logs"("actor_user_id", "created_at");

CREATE INDEX IF NOT EXISTS "audit_logs_action_created_at_idx"
  ON "public"."audit_logs"("action", "created_at");

CREATE INDEX IF NOT EXISTS "audit_logs_created_at_idx"
  ON "public"."audit_logs"("created_at");

-- Notices, Events & RSVPs
CREATE INDEX IF NOT EXISTS "notices_is_pinned_created_at_idx"
  ON "public"."notices"("is_pinned", "created_at");

CREATE INDEX IF NOT EXISTS "events_start_at_idx"
  ON "public"."events"("start_at");

CREATE INDEX IF NOT EXISTS "events_drive_id_idx"
  ON "public"."events"("drive_id");

CREATE INDEX IF NOT EXISTS "notice_rsvps_notice_id_created_at_idx"
  ON "public"."notice_rsvps"("notice_id", "created_at");
