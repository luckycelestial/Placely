export interface ParsedSeceStudentEmail {
  email: string;
  name: string;
  joiningYear: number;
  graduationYear: number;
  department: string;
}

const DEPT_ALIAS_MAP: Record<string, string> = {
  aids: "AI&DS",
  aiml: "AI&ML",
};

const SECE_STUDENT_EMAIL_RE = /^([a-z][a-z0-9._-]*?)(20\d{2})([a-z]{2,4})@sece\.ac\.in$/i;

function formatNameParts(rawLocalName: string): string {
  return rawLocalName
    .split(/[._-]+/)
    .map((part) => part.trim())
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1).toLowerCase())
    .join(" ");
}

function normalizeDepartmentCode(rawDept: string): string {
  const lower = rawDept.trim().toLowerCase();
  return DEPT_ALIAS_MAP[lower] ?? rawDept.trim().toUpperCase();
}

/**
 * Parses institutional student emails of the form:
 * - `name.initial202xdept@sece.ac.in` (e.g. `pavithran.r2023cse@sece.ac.in`)
 * - `name202xdept@sece.ac.in` (no initial, e.g. `arjun2024aids@sece.ac.in`)
 * Supports 2-4 letter department codes (`it`, `cse`, `ece`, `aids`, `aiml`, `mech`, `csbs`, etc.).
 * Returns `null` if the email does not match the student pattern.
 */
export function parseSeceStudentEmail(email: string): ParsedSeceStudentEmail | null {
  const normalized = email.trim().toLowerCase();
  const match = normalized.match(SECE_STUDENT_EMAIL_RE);
  if (!match) return null;

  const [, rawName, yearStr, rawDept] = match;
  const name = formatNameParts(rawName);
  if (!name) return null;

  const joiningYear = Number.parseInt(yearStr, 10);
  return {
    email: normalized,
    name,
    joiningYear,
    graduationYear: joiningYear + 4,
    department: normalizeDepartmentCode(rawDept),
  };
}
