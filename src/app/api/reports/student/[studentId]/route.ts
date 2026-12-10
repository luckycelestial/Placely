import { NextResponse } from "next/server";
import { handleApiError } from "@/shared/errors/api-error";
import { checkRateLimit, getClientIp, rateLimitExceededResponse } from "@/shared/security/rate-limit";
import {
  applyAuthCookiesToResponse,
  isPrivilegedStaffRole,
  resolveRequestAuth,
  type ResolvedRequestAuth,
} from "@/modules/auth/server";
import { generateStudentReport } from "@/modules/analytics/server";

export const runtime = "nodejs";

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function GET(
  req: Request,
  context: { params: Promise<{ studentId: string }> }
) {
  let authResult: ResolvedRequestAuth | null = null;
  const withAuthCookies = (res: NextResponse): NextResponse =>
    authResult ? applyAuthCookiesToResponse(res, authResult) : res;

  try {
    const rl = checkRateLimit({ key: `report-pdf:${getClientIp(req)}`, limit: 20, windowMs: 60_000 });
    if (!rl.allowed) return rateLimitExceededResponse(rl.retryAfterSeconds);

    authResult = await resolveRequestAuth(req);
    const { authUser } = authResult;
    if (!authUser) {
      return withAuthCookies(NextResponse.json({ error: "Unauthorized" }, { status: 401 }));
    }

    const { studentId } = await context.params;
    if (!studentId || !UUID_REGEX.test(studentId)) {
      return withAuthCookies(NextResponse.json({ error: "Invalid student ID" }, { status: 400 }));
    }

    if (!isPrivilegedStaffRole(authUser.role) && authUser.studentId !== studentId) {
      return withAuthCookies(NextResponse.json({ error: "Forbidden" }, { status: 403 }));
    }

    const blob = await generateStudentReport(studentId);
    const arrayBuffer = await blob.arrayBuffer();

    return withAuthCookies(new NextResponse(arrayBuffer, {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="student_report_${studentId}.pdf"`,
        "Cache-Control": "private, no-store, max-age=0",
        "X-Content-Type-Options": "nosniff",
      },
    }));
  } catch (err: unknown) {
    return withAuthCookies(handleApiError(err, "Student PDF Report Error"));
  }
}
