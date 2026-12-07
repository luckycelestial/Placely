export interface DriveEligibilityRules {
  // Canonical camelCase properties
  minCgpa?: number;
  allowedDepartments?: string[];
  maxActiveArrears?: number;
  allowHistoryOfBacklogs?: boolean;
  targetGraduationYear?: number;
  // Legacy snake_case properties supported seamlessly
  min_cgpa?: number;
  branches?: string[];
  backlogs_allowed?: number;
  history_of_arrears?: boolean;
  bypass_placement_lock_students?: string[];
}

export interface StudentEligibilitySubject {
  id?: string;
  register_number?: string | null;
  cgpa?: number | string | null;
  department?: string | null;
  branch?: string | null;
  active_arrears?: number | null;
  backlogs?: number | null;
  history_of_backlogs?: boolean | null;
  history_of_arrears?: boolean | null;
  year?: number | null;
  isPlacementLocked?: boolean;
}

export interface EligibilityEvaluationResult {
  isEligible: boolean;
  reasons: string[];
}

export interface Drive {
  id: string;
  company_id: string;
  role_title: string;
  location: string;
  package_ctc: string;
  application_start?: string | null;
  application_end: string;
  drive_start?: string | null;
  drive_end?: string | null;
  drive_type: string;
  status: string;
  eligibility_rules: {
    branches: string[];
    min_cgpa: number;
    backlogs_allowed: number;
    history_of_arrears: boolean;
    bypass_placement_lock_students?: string[];
  };
  companies: {
    name: string;
    logo_url: string;
    theme_color: string;
  };
  isEligible?: boolean;
  ineligibleReasons?: string[];
}

export interface ResolvedState {
  phase: 'pre_open' | 'open' | 'ongoing' | 'completed';
  isEligible: boolean;
  ineligibleReasons: string[];
  hasApplied: boolean;
  cardBorder: string;
  ctaText: string;
  ctaClass: string;
  ctaDisabled: boolean;
  opacityClass: string;
}

export interface StudentAcademicRecord {
  cgpa?: string | number;
  active_arrears?: number;
  history_of_arrears?: boolean;
}

export interface StudentPreference {
  work_mode_preference?: string;
}

export interface StudentProfileRecord {
  id?: string;
  department?: string;
  register_number?: string;
  roll_number?: string;
  cgpa?: string | number | null;
  active_arrears?: number | null;
  history_of_backlogs?: boolean | null;
  student_profiles?: Record<string, unknown> | null;
  student_academics?: StudentAcademicRecord | StudentAcademicRecord[];
  student_preferences?: StudentPreference | StudentPreference[];
}

export interface StudentInfo {
  branch: string;
  cgpa: number;
  backlogs: number;
  history_of_arrears: boolean;
  isPlacementLocked?: boolean;
  registerNumber?: string;
  id?: string;
}

export interface DriveFilters {
  eligibility: string;
  phase: string;
  location: string;
  minCtc: number;
}
