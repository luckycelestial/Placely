-- Update trigger functions to recognize database administrative roles
CREATE OR REPLACE FUNCTION public.prevent_student_academic_modification()
RETURNS trigger AS $$
BEGIN
  -- If the caller is an admin, postgres, supabase_admin, or service_role, allow the update
  IF current_user IN ('postgres', 'supabase_admin', 'service_role') OR
     public.is_admin() OR
     current_setting('request.jwt.claim.role', true) = 'service_role' THEN
    RETURN NEW;
  END IF;

  -- If called by student, verify no academic, verification or identifier columns were modified
  IF (OLD.cgpa IS DISTINCT FROM NEW.cgpa) OR
     (OLD.active_arrears IS DISTINCT FROM NEW.active_arrears) OR
     (OLD.history_of_backlogs IS DISTINCT FROM NEW.history_of_backlogs) OR
     (OLD.tenth_score IS DISTINCT FROM NEW.tenth_score) OR
     (OLD.twelfth_score IS DISTINCT FROM NEW.twelfth_score) OR
     (OLD.diploma_score IS DISTINCT FROM NEW.diploma_score) OR
     (OLD.semester_cgpa IS DISTINCT FROM NEW.semester_cgpa) OR
     (OLD.department IS DISTINCT FROM NEW.department) OR
     (OLD.year IS DISTINCT FROM NEW.year) OR
     (OLD.register_number IS DISTINCT FROM NEW.register_number) OR
     (OLD.placement_status IS DISTINCT FROM NEW.placement_status) THEN
    RAISE EXCEPTION 'Forbidden: Students are not authorized to modify academic or verification records.';
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

CREATE OR REPLACE FUNCTION public.prevent_user_role_escalation()
RETURNS trigger AS $$
BEGIN
  IF current_user IN ('postgres', 'supabase_admin', 'service_role') OR
     public.is_admin() OR
     current_setting('request.jwt.claim.role', true) = 'service_role' THEN
    RETURN NEW;
  END IF;

  IF (OLD.role IS DISTINCT FROM NEW.role) THEN
    RAISE EXCEPTION 'Forbidden: Non-admin users cannot change user roles.';
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;
