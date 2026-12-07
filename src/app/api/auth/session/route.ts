import { NextResponse } from "next/server";
import { getAuthenticatedUser } from "@/modules/auth/server";

export const runtime = "nodejs";

/**
 * Resolves the caller's verified identity, role, and student ID server-side
 * without exposing raw database queries to browser Supabase clients.
 */
export async function GET(req: Request) {
  try {
    const authUser = await getAuthenticatedUser(req);
    if (!authUser) {
      return NextResponse.json(
        { authenticated: false, role: "guest" },
        { status: 401 }
      );
    }

    return NextResponse.json({
      authenticated: true,
      userId: authUser.id,
      email: authUser.email,
      role: authUser.role,
      studentId: authUser.studentId,
    });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Failed to verify session";
    return NextResponse.json(
      { authenticated: false, role: "guest", error: msg },
      { status: 500 }
    );
  }
}
