import { NextResponse } from "next/server";
import { z } from "zod";
import {
  closeForm,
  duplicateForm,
  publishForm,
  reopenForm,
  unpublishForm,
} from "@/modules/forms/services/form-service";
import { AppError, handleApiError } from "@/shared/errors/api-error";
import { assertUuid, enforceFormsRateLimit, requireStaffFormsAuth } from "../../_auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const actionBodySchema = z.object({
  action: z.enum(["publish", "unpublish", "close", "reopen", "duplicate"]),
});

type RouteContext = { params: Promise<{ id: string }> };

export async function POST(req: Request, context: RouteContext) {
  const limited = enforceFormsRateLimit(req, "action", 30);
  if (limited) return limited;

  let withCookies = (res: NextResponse) => res;
  try {
    const { id } = await context.params;
    const formId = assertUuid(id, "form ID");

    const { authUser, withAuthCookies } = await requireStaffFormsAuth(req);
    withCookies = withAuthCookies;

    const body = await req.json();
    const parsed = actionBodySchema.safeParse(body);
    if (!parsed.success) {
      throw new AppError("Invalid form action.", 400, "VALIDATION_ERROR");
    }

    let result;
    switch (parsed.data.action) {
      case "publish":
        result = await publishForm(authUser.id, formId);
        break;
      case "unpublish":
        result = await unpublishForm(authUser.id, formId);
        break;
      case "close":
        result = await closeForm(authUser.id, formId);
        break;
      case "reopen":
        result = await reopenForm(authUser.id, formId);
        break;
      case "duplicate":
        result = await duplicateForm(authUser.id, formId);
        break;
    }

    return withAuthCookies(NextResponse.json({ success: true, data: result }));
  } catch (err) {
    return withCookies(handleApiError(err, "Form Action"));
  }
}
