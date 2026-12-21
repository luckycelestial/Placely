import { DEFAULT_DEPARTMENTS } from "../constants/departments";

export interface ParsedSeceStudentEmail {
  email: string;
  name: string;
  joiningYear: number;
  graduationYear: number;
  department: string;
  isLateralEntry: boolean;
}

const DEPT_ALIAS_MAP: Record<string, string> = {
  aids: "AI&DS",
  aiml: "AI&ML",
};

// Supports:
// - Regular: name[.initial]202x<2-4 letter dept>@sece.ac.in (e.g. 2023cse, 2024aids, 2023it)
// - Lateral entry: name[.initial]202xl<2-4 letter dept>@sece.ac.in (e.g. 2024lcse, 2024laids, 2024lit)
const SECE_STUDENT_EMAIL_RE = /^([a-z][a-z0-9._-]*?)(20\d{2})(l?)([a-z]{2,4})@sece\.ac\.in$/i;

function formatNameParts(rawLocalName: string): string {
  const parts = rawLocalName
    .split(/[._-]+/)
    .map((part) => part.trim())
    .filter(Boolean);

  return parts
    .map((part, idx) => {
      if (idx > 0 && part.length <= 3) {
        return part.toUpperCase().split("").join(" ");
      }
      return part.charAt(0).toUpperCase() + part.slice(1).toLowerCase();
    })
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
 * - Lateral entry: `name.initial202xldept@sece.ac.in` (e.g. `karthik.s2024lcse@sece.ac.in`,
 *   joining in 2nd year -> graduationYear = joiningYear + 3)
 * Supports 2-4 letter department codes (`it`, `cse`, `ece`, `aids`, `aiml`, `mech`, `csbs`, etc.).
 * Returns `null` if the email does not match the student pattern.
 */
const KNOWN_DEPT_TOKENS = new Set(
  DEFAULT_DEPARTMENTS.map((d) => d.replace(/[^a-z0-9]/gi, "").toUpperCase())
);

/**
 * Extracts a formatted student name from Google Workspace display names
 * (e.g. `"PAVITHRAN P N AIDS"` -> `"Pavithran P N"`), stripping a trailing
 * department token when present.
 */
export function extractNameFromGoogleDisplayName(
  displayName: string | null | undefined,
  departmentHint?: string
): string | null {
  const raw = displayName?.trim();
  if (!raw) return null;

  const tokens = raw.split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return null;

  const normalizedHint = (departmentHint || "").replace(/[^a-z0-9]/gi, "").toUpperCase();
  const lastToken = tokens[tokens.length - 1].replace(/[^a-z0-9]/gi, "").toUpperCase();
  const hasTrailingDept =
    tokens.length >= 2 &&
    ((normalizedHint && lastToken === normalizedHint) || KNOWN_DEPT_TOKENS.has(lastToken));

  const nameTokens = hasTrailingDept ? tokens.slice(0, -1) : tokens;
  if (nameTokens.length === 0) return null;

  return nameTokens
    .map((token, idx) => {
      if (idx > 0 && token.length <= 2) {
        return token.toUpperCase();
      }
      return token.charAt(0).toUpperCase() + token.slice(1).toLowerCase();
    })
    .join(" ");
}

export function parseSeceStudentEmail(email: string): ParsedSeceStudentEmail | null {
  const normalized = email.trim().toLowerCase();
  const match = normalized.match(SECE_STUDENT_EMAIL_RE);
  if (!match) return null;

  const [, rawName, yearStr, lateralPrefix, rawDept] = match;
  const name = formatNameParts(rawName);
  if (!name) return null;

  const joiningYear = Number.parseInt(yearStr, 10);
  const isLateralEntry = lateralPrefix.toLowerCase() === "l";
  const graduationYear = isLateralEntry ? joiningYear + 3 : joiningYear + 4;

  return {
    email: normalized,
    name,
    joiningYear,
    graduationYear,
    department: normalizeDepartmentCode(rawDept),
    isLateralEntry,
  };
}
