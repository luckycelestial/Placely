import { NextResponse } from "next/server";
import { isPrivilegedStaffRole } from "@/modules/auth/server";
import { createFormSchema } from "@/modules/forms/schemas/form-schema";
import { createForm, listAdminForms, listStudentForms } from "@/modules/forms/services/form-service";
import { AppError, handleApiError } from "@/shared/errors/api-error";
import {
  enforceFormsRateLimit,
  requireStaffFormsAuth,
  resolveFormsAuth,
} from "./_auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const limited = enforceFormsRateLimit(req, "list", 90);
  if (limited) return limited;

  let withCookies = (res: NextResponse) => res;
  try {
    const { authResult, withAuthCookies } = await resolveFormsAuth(req);
    withCookies = withAuthCookies;
    const authUser = authResult.authUser!;

    if (isPrivilegedStaffRole(authUser.role)) {
      const url = new URL(req.url);
      const status = url.searchParams.get("status") ?? undefined;
      const search = url.searchParams.get("search") ?? undefined;
      const forms = await listAdminForms({ status, search });
      return withAuthCookies(NextResponse.json({ success: true, data: forms }));
    }

    if (authUser.role === "student" && authUser.studentId) {
      const forms = await listStudentForms(authUser.studentId);
      return withAuthCookies(NextResponse.json({ success: true, data: forms }));
    }

    throw new AppError("Forbidden", 403, "FORBIDDEN");
  } catch (err) {
    return withCookies(handleApiError(err, "Forms List"));
  }
}

export async function POST(req: Request) {
  const limited = enforceFormsRateLimit(req, "create", 30);
  if (limited) return limited;

  let withCookies = (res: NextResponse) => res;
  try {
    const { authUser, withAuthCookies } = await requireStaffFormsAuth(req);
    withCookies = withAuthCookies;

    const body = await req.json();
    const parsed = createFormSchema.safeParse(body);
    if (!parsed.success) {
      throw new AppError(
        parsed.error.issues[0]?.message || "Invalid form payload.",
        400,
        "VALIDATION_ERROR"
      );
    }

    const created = await createForm(authUser.id, parsed.data);
    return withAuthCookies(NextResponse.json({ success: true, data: created }, { status: 201 }));
  } catch (err) {
    return withCookies(handleApiError(err, "Create Form"));
  }
}
