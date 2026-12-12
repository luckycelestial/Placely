import { NextResponse } from "next/server";
import { isPrivilegedStaffRole } from "@/modules/auth/server";
import { updateFormSchema } from "@/modules/forms/schemas/form-schema";
import {
  deleteForm,
  getAdminFormById,
  getStudentFormDetail,
  updateForm,
} from "@/modules/forms/services/form-service";
import { AppError, handleApiError } from "@/shared/errors/api-error";
import {
  assertUuid,
  enforceFormsRateLimit,
  requireStaffFormsAuth,
  resolveFormsAuth,
} from "../_auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ id: string }> };

export async function GET(req: Request, context: RouteContext) {
  const limited = enforceFormsRateLimit(req, "detail", 90);
  if (limited) return limited;

  let withCookies = (res: NextResponse) => res;
  try {
    const { id } = await context.params;
    const formId = assertUuid(id, "form ID");

    const { authResult, withAuthCookies } = await resolveFormsAuth(req);
    withCookies = withAuthCookies;
    const authUser = authResult.authUser!;

    if (isPrivilegedStaffRole(authUser.role)) {
      const form = await getAdminFormById(formId);
      return withAuthCookies(NextResponse.json({ success: true, data: form }));
    }

    if (authUser.role === "student" && authUser.studentId) {
      const form = await getStudentFormDetail(formId, authUser.studentId);
      return withAuthCookies(NextResponse.json({ success: true, data: form }));
    }

    throw new AppError("Forbidden", 403, "FORBIDDEN");
  } catch (err) {
    return withCookies(handleApiError(err, "Form Detail"));
  }
}

export async function PATCH(req: Request, context: RouteContext) {
  const limited = enforceFormsRateLimit(req, "update", 60);
  if (limited) return limited;

  let withCookies = (res: NextResponse) => res;
  try {
    const { id } = await context.params;
    const formId = assertUuid(id, "form ID");

    const { authUser, withAuthCookies } = await requireStaffFormsAuth(req);
    withCookies = withAuthCookies;

    const body = await req.json();
    const parsed = updateFormSchema.safeParse(body);
    if (!parsed.success) {
      throw new AppError(
        parsed.error.issues[0]?.message || "Invalid form update payload.",
        400,
        "VALIDATION_ERROR"
      );
    }

    const updated = await updateForm(authUser.id, formId, parsed.data);
    return withAuthCookies(NextResponse.json({ success: true, data: updated }));
  } catch (err) {
    return withCookies(handleApiError(err, "Update Form"));
  }
}

export async function DELETE(req: Request, context: RouteContext) {
  const limited = enforceFormsRateLimit(req, "delete", 30);
  if (limited) return limited;

  let withCookies = (res: NextResponse) => res;
  try {
    const { id } = await context.params;
    const formId = assertUuid(id, "form ID");

    const { authUser, withAuthCookies } = await requireStaffFormsAuth(req);
    withCookies = withAuthCookies;

    await deleteForm(authUser.id, formId);
    return withAuthCookies(NextResponse.json({ success: true }));
  } catch (err) {
    return withCookies(handleApiError(err, "Delete Form"));
  }
}
