import { DEFAULT_DEPARTMENTS } from '@/shared/constants/departments';

export const DEPARTMENTS = ["All Departments", ...DEFAULT_DEPARTMENTS] as const;

export const STATUSES = ["All Statuses", "Placed", "Unplaced", "Applied", "In-Process"] as const;

export interface ColumnMapping {
  source: string;
  target: string;
}

export interface StudentFieldDef {
  id: string;
  label: string;
  required: boolean;
  validate?: (v: unknown) => true | string;
}

export const STUDENT_FIELDS: StudentFieldDef[] = [
  { id: "register_number", label: "Register Number", required: true, validate: (v: unknown) => (typeof v === 'string' && /^[A-Z0-9]{6,12}$/i.test(v)) || "Must be 6-12 alphanumeric characters" },
  { id: "name", label: "Full Name", required: true, validate: (v: unknown) => (typeof v === 'string' && v.length >= 3) || "Name too short" },
  { id: "email", label: "College Email (Login)", required: true, validate: (v: unknown) => (typeof v === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) || "Invalid email format" },
  { id: "personal_email", label: "Personal Email", required: false, validate: (v: unknown) => !v || (typeof v === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) || "Invalid email format" },
  { id: "department", label: "Department", required: true, validate: (v: unknown) => (typeof v === 'string' && DEFAULT_DEPARTMENTS.includes(v)) || `Must be one of: ${DEFAULT_DEPARTMENTS.join(", ")}` },
  { id: "year", label: "Batch", required: true, validate: (v: unknown) => [1, 2, 3, 4].includes(Number(v)) || (Number(v) >= 2000 && Number(v) <= 2100) || "Must be 1-4 or a valid Batch end-year (e.g. 2026)" },
  { id: "roll_number", label: "Roll Number", required: false },
  { id: "section", label: "Section", required: false },
  { id: "gender", label: "Gender", required: false, validate: (v: unknown) => (typeof v === 'string' && ["Male", "Female", "Other", ""].includes(v)) || "Must be Male, Female, or Other" },
  { id: "date_of_birth", label: "Date of Birth (YYYY-MM-DD)", required: false },
  { id: "phone", label: "Mobile Number", required: false },
  { id: "address", label: "Address", required: false },
  { id: "permanent_address", label: "Permanent Address", required: false },
  { id: "city", label: "City", required: false },
  { id: "state", label: "State", required: false },
  { id: "pincode", label: "Pincode", required: false },
  { id: "cgpa", label: "CGPA", required: false, validate: (v: unknown) => (Number(v) >= 0 && Number(v) <= 10) || "Must be 0-10" },
  { id: "tenth_score", label: "10th Score (%)", required: false, validate: (v: unknown) => (Number(v) >= 0 && Number(v) <= 100) || "Must be 0-100" },
  { id: "twelfth_score", label: "12th Score (%)", required: false, validate: (v: unknown) => (Number(v) >= 0 && Number(v) <= 100) || "Must be 0-100" },
  { id: "diploma_score", label: "Diploma Score (%)", required: false, validate: (v: unknown) => !v || (Number(v) >= 0 && Number(v) <= 100) || "Must be 0-100" },
  { id: "active_arrears", label: "Active Arrears (Current)", required: false, validate: (v: unknown) => Number(v) >= 0 || "Cannot be negative" },
  { id: "history_of_arrears", label: "History of Arrears (true/false)", required: false, validate: (v: unknown) => ["true","false","0","1","yes","no",""].includes(String(v).toLowerCase()) || "Must be true or false" },
  { id: "backlog_count", label: "Total Backlog Count", required: false, validate: (v: unknown) => Number(v) >= 0 || "Cannot be negative" },
  { id: "linkedin_url", label: "LinkedIn URL", required: false },
  { id: "github_url", label: "GitHub URL", required: false },
  { id: "portfolio_url", label: "Portfolio URL", required: false },
  { id: "resume_url", label: "Resume URL", required: false },
];

export interface AdminStudent {
  id: string;
  name: string;
  regNo: string;
  rollNo?: string;
  gender?: string;
  dob?: string;
  email?: string;
  personal_email?: string;
  phone?: string;
  address?: string;
  city?: string;
  state?: string;
  pincode?: string;
  linkedin_url?: string;
  github_url?: string;
  portfolio_url?: string;
  dept: string;
  section?: string;
  year: string;
  cgpa: number;
  tenth_score?: number;
  twelfth_score?: number;
  diploma_score?: number | null;
  backlog_count?: number;
  active_arrears?: number;
  history_of_arrears?: boolean;
  semester_cgpa?: Record<string, number>;
  leetcode: number;
  specializations: string[];
  missing_fields: string[];
  verification: string;
  resume_url?: string;
  avatar_url?: string;
  status: string;
  company?: string;
  package_ctc?: string | number;
  eligible: boolean;
  reason?: string;
  jdMatch?: {
    matchPercent: number;
    matchedSkills: string[];
    missingSkills: string[];
    matchedProjectCount: number;
  };
}

export interface JdFilterInput {
  jdText?: string;
  skills?: string[];
  minCgpa?: number;
  maxArrears?: number;
  dept?: string;
  status?: string;
  minMatchPercent?: number;
}

export interface JdFilterResponse {
  students: AdminStudent[];
  extractedSkills: string[];
  detectedMinCgpa?: number;
  detectedMaxArrears?: number;
}

export type SortField = 'name' | 'dept' | 'cgpa' | 'technical' | 'profile' | 'status';

export interface CreateStudentInput {
  name: string;
  email?: string;
  regNo: string;
  dept: string;
  year: string | number;
  personalEmail?: string;
  personal_email?: string;
}

export interface RawStudentInput extends Record<string, any> {
  register_number?: string;
  regNo?: string;
  name?: string;
  email?: string;
  department?: string;
  dept?: string;
  year?: string | number;
  section?: string;
  gender?: string;
  date_of_birth?: string;
  dob?: string;
  roll_number?: string;
  rollNo?: string;
  phone?: string;
  college_email?: string;
  personal_email?: string;
  personalEmail?: string;
  address?: string;
  permanent_address?: string;
  city?: string;
  state?: string;
  pincode?: string;
  cgpa?: string | number;
  tenth_score?: string | number;
  twelfth_score?: string | number;
  diploma_score?: string | number;
  active_arrears?: string | number;
  backlog_count?: string | number;
  history_of_arrears?: boolean | string | number;
  history_of_backlogs?: boolean | string | number;
  historyOfBacklogs?: boolean | string | number;
  semester_cgpa?: Record<string, number>;
  linkedin_url?: string;
  github_url?: string;
  portfolio_url?: string;
  resume_url?: string;
  placement_interest?: string;
  work_mode_preference?: string;
  preferred_roles?: unknown;
  preferred_locations?: unknown;
  specializations?: unknown;
}
