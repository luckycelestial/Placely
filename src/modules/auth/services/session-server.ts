import "server-only";
import { serverDb } from "@/infrastructure/database/server-db";
import {
  findStudentIdByUserId,
  findUserByEmail,
  findUserById,
  mapDbRoleToUserRole,
} from "../repositories/user-repo";
import type { AuthenticatedUser } from "../types";

export const AUTH_COOKIE_NAME = "placely-access-token";

function extractCookieToken(req: Request, name: string): string | null {
  const cookieHeader = req.headers.get("cookie");
  if (!cookieHeader) return null;
  const parts = cookieHeader.split(";");
  for (const part of parts) {
    const [rawKey, ...rest] = part.trim().split("=");
    if (rawKey === name) {
      const value = rest.join("=").trim();
      return value ? decodeURIComponent(value) : null;
    }
  }
  return null;
}

/**
 * Extracts and verifies the caller's Supabase Bearer JWT (from Authorization header
 * or HttpOnly cookie) and resolves their registered role and student profile from
 * public.users / public.students.
 */
export async function getAuthenticatedUser(req: Request): Promise<AuthenticatedUser | null> {
  const authHeader = req.headers.get("authorization");
  let token = "";

  if (authHeader && authHeader.startsWith("Bearer ")) {
    token = authHeader.substring(7).trim();
  } else {
    token = extractCookieToken(req, AUTH_COOKIE_NAME) || "";
  }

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
