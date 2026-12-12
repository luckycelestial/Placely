import { NextResponse } from "next/server";
import {
  listFormResponses,
  submitStudentFormResponse,
} from "@/modules/forms/services/form-service";
import { AppError, handleApiError } from "@/shared/errors/api-error";
import {
  assertUuid,
  enforceFormsRateLimit,
  requireStaffFormsAuth,
  requireStudentFormsAuth,
} from "../../_auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ id: string }> };

export async function GET(req: Request, context: RouteContext) {
  const limited = enforceFormsRateLimit(req, "responses_list", 60);
  if (limited) return limited;

  let withCookies = (res: NextResponse) => res;
  try {
    const { id } = await context.params;
    const formId = assertUuid(id, "form ID");

    const { withAuthCookies } = await requireStaffFormsAuth(req);
    withCookies = withAuthCookies;

    const url = new URL(req.url);
    const page = Number(url.searchParams.get("page") ?? "1") || 1;
    const limit = Number(url.searchParams.get("limit") ?? "25") || 25;
    const search = url.searchParams.get("search") ?? undefined;
    const department = url.searchParams.get("department") ?? undefined;
    const yearRaw = url.searchParams.get("year");
    const year = yearRaw ? Number(yearRaw) : undefined;

    const result = await listFormResponses(formId, {
      page,
      limit,
      search,
      department,
      year: year && Number.isFinite(year) ? year : undefined,
    });

    return withAuthCookies(NextResponse.json({ success: true, data: result }));
  } catch (err) {
    return withCookies(handleApiError(err, "List Form Responses"));
  }
}

export async function POST(req: Request, context: RouteContext) {
  const limited = enforceFormsRateLimit(req, "submit", 20);
  if (limited) return limited;

  let withCookies = (res: NextResponse) => res;
  try {
    const { id } = await context.params;
    const formId = assertUuid(id, "form ID");

    const { authUser, studentId, withAuthCookies } = await requireStudentFormsAuth(req, {
      requireConsent: true,
    });
    withCookies = withAuthCookies;

    const body = await req.json();
    if (!body || typeof body !== "object" || Array.isArray(body) || !("answers" in body)) {
      throw new AppError("Request body must contain an 'answers' object.", 400, "VALIDATION_ERROR");
    }

    const created = await submitStudentFormResponse(
      formId,
      studentId,
      authUser.id,
      (body as { answers: unknown }).answers
    );

    return withAuthCookies(NextResponse.json({ success: true, data: created }, { status: 201 }));
  } catch (err) {
    return withCookies(handleApiError(err, "Submit Form Response"));
  }
}
