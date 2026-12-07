import { NextResponse } from "next/server";
import { serverServices } from "@/server";
import { verifyTurnstileToken } from "@/infrastructure/integrations";
import {
  getAuthenticatedUser,
  buildActionPolicies,
  checkPolicyRole,
  BOT_PROTECTED_ACTIONS,
  type AuthenticatedUser,
} from "@/modules/auth/server";

const ACTION_POLICIES = buildActionPolicies(serverServices);

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const { action, args = [], turnstileToken } = body;

    if (!action || typeof action !== "string") {
      return NextResponse.json(
        { success: false, error: "Action name is required." },
        { status: 400 }
      );
    }

    // 1. Strict Allowlist Gate: Reject unapproved actions or generic database helpers
    const policy = ACTION_POLICIES[action];
    if (!policy) {
      console.warn(`[Security Gate] Blocked unregistered action: '${action}'`);
      return NextResponse.json(
        { success: false, error: `Action '${action}' is not permitted.` },
        { status: 403 }
      );
    }

    // 2. Authentication Enforcement: Require an authenticated session by default
    const authUser = await getAuthenticatedUser(req);
    if (policy.role !== "public" && !authUser) {
      return NextResponse.json(
        { success: false, error: "Unauthorized: Authentication required." },
        { status: 401 }
      );
    }

    // 3. Minimum Role Enforcement
    if (policy.role !== "public" && authUser && !checkPolicyRole(policy.role, authUser.role)) {
      return NextResponse.json(
        { success: false, error: "Forbidden: Admin privileges required." },
        { status: 403 }
      );
    }

    // 4. Ownership Boundary Check
    if (policy.ownership) {
      const effectiveUser: AuthenticatedUser = authUser || { id: "anonymous", role: "guest" };
      const isOwner = await policy.ownership(effectiveUser, args);
      if (!isOwner) {
        return NextResponse.json(
          { success: false, error: "Forbidden: You do not have permission to access or modify this record." },
          { status: 403 }
        );
      }
    }

    // 5. Argument Sanitization
    let finalArgs = args;
    if (policy.sanitizeArgs && authUser) {
      finalArgs = policy.sanitizeArgs(authUser, args);
    }

    // 6. Bot Protection Verification (Turnstile)
    if (BOT_PROTECTED_ACTIONS[action]) {
      const token = req.headers.get("cf-turnstile-response") || turnstileToken;
      const remoteIp = req.headers.get("x-forwarded-for") ?? undefined;
      const expectedAction = BOT_PROTECTED_ACTIONS[action];

      const result = await verifyTurnstileToken({ token, expectedAction, remoteIp });
      if (!result.success) {
        return NextResponse.json(
          { success: false, error: `Bot protection check failed: ${result.error}` },
          { status: 403 }
        );
      }
    }

    // 7. Execute Server Action
    const fn = serverServices[action];
    if (typeof fn !== "function") {
      return NextResponse.json(
        { success: false, error: `Action '${action}' is currently unavailable.` },
        { status: 404 }
      );
    }

    const result = await fn(...(Array.isArray(finalArgs) ? finalArgs : []));
    return NextResponse.json({ success: true, data: result });
  } catch (error: unknown) {
    console.error("[API RPC Error]:", error);
    const errorMessage = error instanceof Error ? error.message : "Internal server error";
    return NextResponse.json(
      { success: false, error: errorMessage },
      { status: 500 }
    );
  }
}
