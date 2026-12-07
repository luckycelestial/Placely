export type UserRole = "admin" | "staff" | "student" | "guest";

export interface AuthenticatedUser {
  id: string;
  email?: string;
  role: UserRole;
  studentId?: string;
}

export interface ResolvedSessionProfile {
  authenticated: boolean;
  role: UserRole;
  userId?: string;
  email?: string;
  studentId?: string;
}

export function isPrivilegedStaffRole(role: UserRole | undefined | null): boolean {
  return role === "admin" || role === "staff";
}
