import { NextResponse } from "next/server";
import {
  applyAuthCookiesToResponse,
  isPrivilegedStaffRole,
  resolveRequestAuth,
  type ResolvedRequestAuth,
} from "@/modules/auth/server";
import { assertRequiredStudentConsent } from "@/modules/compliance/server";
import { AppError } from "@/shared/errors/api-error";
import { checkRateLimit, getClientIp, rateLimitExceededResponse } from "@/shared/security/rate-limit";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function assertUuid(value: string, label = "ID"): string {
  if (!UUID_RE.test(value)) {
    throw new AppError(`Invalid ${label}.`, 400, "VALIDATION_ERROR");
  }
  return value;
}

export function enforceFormsRateLimit(req: Request, bucket: string, limit = 60): NextResponse | null {
  const rl = checkRateLimit({ key: `forms:${bucket}:${getClientIp(req)}`, limit, windowMs: 60_000 });
  if (!rl.allowed) {
    return rateLimitExceededResponse(rl.retryAfterSeconds);
  }
  return null;
}

export async function resolveFormsAuth(req: Request): Promise<{
  authResult: ResolvedRequestAuth;
  withAuthCookies: (res: NextResponse) => NextResponse;
}> {
  const authResult = await resolveRequestAuth(req);
  const withAuthCookies = (res: NextResponse): NextResponse =>
    applyAuthCookiesToResponse(res, authResult);

  if (!authResult.authUser) {
    throw new AppError("Unauthorized", 401, "UNAUTHORIZED");
  }
  return { authResult, withAuthCookies };
}

export async function requireStaffFormsAuth(req: Request) {
  const ctx = await resolveFormsAuth(req);
  const { authUser } = ctx.authResult;
  if (!authUser || !isPrivilegedStaffRole(authUser.role)) {
    throw new AppError("Forbidden: Staff/Admin access required.", 403, "FORBIDDEN");
  }
  return { ...ctx, authUser };
}

export async function requireStudentFormsAuth(req: Request, options?: { requireConsent?: boolean }) {
  const ctx = await resolveFormsAuth(req);
  const { authUser } = ctx.authResult;
  if (!authUser || authUser.role !== "student" || !authUser.studentId || !UUID_RE.test(authUser.studentId)) {
    throw new AppError("Forbidden: Student access required.", 403, "FORBIDDEN");
  }
  if (options?.requireConsent) {
    await assertRequiredStudentConsent(authUser.id);
  }
  return { ...ctx, authUser, studentId: authUser.studentId };
}
