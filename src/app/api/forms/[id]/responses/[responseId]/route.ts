import { NextResponse } from "next/server";
import { getFormResponseById } from "@/modules/forms/services/form-service";
import { handleApiError } from "@/shared/errors/api-error";
import { assertUuid, enforceFormsRateLimit, requireStaffFormsAuth } from "../../../_auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ id: string; responseId: string }> };

export async function GET(req: Request, context: RouteContext) {
  const limited = enforceFormsRateLimit(req, "response_detail", 60);
  if (limited) return limited;

  let withCookies = (res: NextResponse) => res;
  try {
    const { id, responseId } = await context.params;
    const formId = assertUuid(id, "form ID");
    const respId = assertUuid(responseId, "response ID");

    const { withAuthCookies } = await requireStaffFormsAuth(req);
    withCookies = withAuthCookies;

    const response = await getFormResponseById(formId, respId);
    return withAuthCookies(NextResponse.json({ success: true, data: response }));
  } catch (err) {
    return withCookies(handleApiError(err, "Get Form Response"));
  }
}
