import { NextResponse } from "next/server";
import { handleApiError } from "@/shared/errors/api-error";
import { extractCorrelationId, logStructured, sanitizeErrorForLog } from "@/shared/observability/logger";
import { recordRequestMetric } from "@/shared/observability/metrics";
import { checkRateLimit, getClientIp, rateLimitExceededResponse } from "@/shared/security/rate-limit";
import { serverServices } from "@/server";
import { verifyTurnstileToken } from "@/infrastructure/integrations";
import { assertRequiredStudentConsent } from "@/modules/compliance/server";
import { rpcRequestEnvelopeSchema, validateRpcArgs } from "@/modules/auth/policies/rpc-schemas";
import {
  resolveRequestAuth,
  applyAuthCookiesToResponse,
  buildActionPolicies,
  checkPolicyRole,
  BOT_PROTECTED_ACTIONS,
  type AuthenticatedUser,
  type ResolvedRequestAuth,
} from "@/modules/auth/server";

const ACTION_POLICIES = buildActionPolicies(serverServices);

const EXPENSIVE_RPC_ACTIONS = new Set([
  "generateSystemReport",
  "generateStudentReport",
  "generateStudentProfilePDF",
  "bulkCreateStudents",
  "bulkUploadResults",
  "bulkCreateOffers",
  "bulkTransitionApplications",
  "generateDriveEligibilityShortlist",
  "autoShortlistDriveApplicants",
  "exportMyPersonalData",
]);

const CONSENT_REQUIRED_STUDENT_ACTIONS = new Set([
  "applyToDrive",
  "applyToDriveWithForm",
  "acceptOffer",
  "updateStudentProfile",
  "createStudentProject",
  "updateStudentProject",
  "upsertStudentDocument",
  "createStudentDocumentEntry",
  "updateStudentDocumentEntry",
]);

const MAX_RPC_BODY_BYTES = 1_048_576; // 1 MiB

export async function POST(req: Request) {
  const startedAt = performance.now();
  const correlationId = extractCorrelationId(req);
  let actionName = "unknown";
  let authResult: ResolvedRequestAuth | null = null;
  const finalize = (res: NextResponse): NextResponse => {
    const withCookies = authResult ? applyAuthCookiesToResponse(res, authResult) : res;
    withCookies.headers.set("x-request-id", correlationId);
    recordRequestMetric({
      endpoint: `rpc:${actionName}`,
      durationMs: performance.now() - startedAt,
      statusCode: withCookies.status,
    });
    return withCookies;
  };
  try {
    const rl = checkRateLimit({ key: `rpc:${getClientIp(req)}`, limit: 200, windowMs: 60_000 });
    if (!rl.allowed) return rateLimitExceededResponse(rl.retryAfterSeconds);

    const contentLengthHeader = req.headers.get("content-length");
    if (contentLengthHeader && Number(contentLengthHeader) > MAX_RPC_BODY_BYTES) {
      return finalize(NextResponse.json(
        { success: false, error: "Request payload exceeds 1 MiB limit." },
        { status: 413 }
      ));
    }
    const rawText = await req.text();
    if (Buffer.byteLength(rawText, "utf8") > MAX_RPC_BODY_BYTES) {
      return finalize(NextResponse.json(
        { success: false, error: "Request payload exceeds 1 MiB limit." },
        { status: 413 }
      ));
    }
    const rawBody = JSON.parse(rawText);
    const envelope = rpcRequestEnvelopeSchema.safeParse(rawBody);
    if (!envelope.success) {
      return finalize(NextResponse.json(
        { success: false, error: envelope.error.issues[0]?.message || "Action name is required." },
        { status: 400 }
      ));
    }

    const { action, args, turnstileToken } = envelope.data;
    actionName = action;

    if (EXPENSIVE_RPC_ACTIONS.has(action)) {
      const expensiveRl = checkRateLimit({
        key: `rpc-expensive:${getClientIp(req)}:${action}`,
        limit: 15,
        windowMs: 60_000,
      });
      if (!expensiveRl.allowed) return finalize(rateLimitExceededResponse(expensiveRl.retryAfterSeconds));
    }

    // 1. Strict Allowlist Gate: Reject unapproved actions or generic database helpers
    const policy = ACTION_POLICIES[action];
    if (!policy) {
      console.warn(`[Security Gate] Blocked unregistered action: '${action}'`);
      return finalize(NextResponse.json(
        { success: false, error: `Action '${action}' is not permitted.` },
        { status: 403 }
      ));
    }

    // 2. Authentication Enforcement: Require an authenticated session by default
    authResult = await resolveRequestAuth(req);
    const { authUser } = authResult;
    if (policy.role !== "public" && !authUser) {
      return finalize(NextResponse.json(
        { success: false, error: "Unauthorized: Authentication required." },
        { status: 401 }
      ));
    }

    // 3. Minimum Role Enforcement
    if (policy.role !== "public" && authUser && !checkPolicyRole(policy.role, authUser.role)) {
      return finalize(NextResponse.json(
        { success: false, error: "Forbidden: Admin privileges required." },
        { status: 403 }
      ));
    }

    // 4. Ownership Boundary Check
    if (policy.ownership) {
      const effectiveUser: AuthenticatedUser = authUser || { id: "anonymous", role: "guest" };
      const isOwner = await policy.ownership(effectiveUser, args);
      if (!isOwner) {
        return finalize(NextResponse.json(
          { success: false, error: "Forbidden: You do not have permission to access or modify this record." },
          { status: 403 }
        ));
      }
    }

    // 4.5. Server-side Mandatory Policy Consent Check for Student Mutations
    if (authUser?.role === "student" && CONSENT_REQUIRED_STUDENT_ACTIONS.has(action)) {
      await assertRequiredStudentConsent(authUser.id);
    }

    // 5. Server-side Input Validation (Zod) on untrusted client args
    const validation = validateRpcArgs(action, Array.isArray(args) ? args : []);
    if (!validation.valid) {
      return finalize(NextResponse.json(
        { success: false, error: validation.error },
        { status: 400 }
      ));
    }

    // 6. Argument Sanitization & Trusted Context Injection
    let finalArgs = args;
    if (policy.sanitizeArgs && authUser) {
      finalArgs = policy.sanitizeArgs(authUser, args);
    }

    // 7. Bot Protection Verification (Turnstile)
    if (BOT_PROTECTED_ACTIONS[action]) {
      const token = req.headers.get("cf-turnstile-response") || turnstileToken;
      const remoteIp = getClientIp(req);
      const expectedAction = BOT_PROTECTED_ACTIONS[action];

      const result = await verifyTurnstileToken({ token, expectedAction, remoteIp });
      if (!result.success) {
        return finalize(NextResponse.json(
          { success: false, error: `Bot protection check failed: ${result.error}` },
          { status: 403 }
        ));
      }
    }

    // 8. Execute Server Action
    const fn = serverServices[action];
    if (typeof fn !== "function") {
      return finalize(NextResponse.json(
        { success: false, error: `Action '${action}' is currently unavailable.` },
        { status: 404 }
      ));
    }

    const result = await fn(...(Array.isArray(finalArgs) ? finalArgs : []));
    return finalize(NextResponse.json({ success: true, data: result }));
  } catch (error: unknown) {
    logStructured({
      severity: "error",
      operation: "rpc.dispatch",
      correlationId,
      route: "/api/rpc",
      action: actionName,
      userId: authResult?.authUser?.id,
      durationMs: Number((performance.now() - startedAt).toFixed(2)),
      error: sanitizeErrorForLog(error),
    });
    return finalize(handleApiError(error, "API RPC Error"));
  }
}
