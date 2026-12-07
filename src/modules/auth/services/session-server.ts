import "server-only";
import { serverDb } from "@/infrastructure/database/server-db";
import {
  findStudentIdByUserId,
  findUserByEmail,
  findUserById,
  mapDbRoleToUserRole,
} from "../repositories/user-repo";
import type { AuthenticatedUser } from "../types";

/**
 * Extracts and verifies the caller's Supabase Bearer JWT session and resolves
 * their registered role and student profile from public.users / public.students.
 */
export async function getAuthenticatedUser(req: Request): Promise<AuthenticatedUser | null> {
  const authHeader = req.headers.get("authorization");
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    return null;
  }

  const token = authHeader.substring(7).trim();
  if (!token) {
    return null;
  }

  try {
    const {
      data: { user },
      error,
    } = await serverDb.auth.getUser(token);
    if (error || !user) {
      return null;
    }

    const dbUser =
      (await findUserById(user.id)) ??
      (user.email ? await findUserByEmail(user.email) : null);

    const resolvedRole = mapDbRoleToUserRole(dbUser?.role);
    let studentId: string | undefined;
    if (resolvedRole === "student" && dbUser?.id) {
      studentId = await findStudentIdByUserId(dbUser.id);
    }

    return {
      id: dbUser?.id || user.id,
      email: user.email || dbUser?.email,
      role: resolvedRole,
      studentId,
    };
  } catch (err) {
    console.warn("[Auth Server] Failed to verify Supabase token:", err);
    return null;
  }
}
