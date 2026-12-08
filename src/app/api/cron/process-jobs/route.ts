import { NextResponse } from "next/server";
import { handleApiError } from "@/shared/errors/api-error";
import { runJobProcessingCycle } from "@/infrastructure/queue";

export async function POST(req: Request) {
  try {
    const authHeader = req.headers.get("authorization");
    const secretKey = process.env.QUEUE_SECRET_KEY;

    if (!secretKey) {
      console.error("[Cron Auth] Critical: QUEUE_SECRET_KEY is not configured.");
      return NextResponse.json({ ok: false, error: "Server authentication misconfigured." }, { status: 500 });
    }

    // Strict authentication check: Header must be present and match Bearer secret
    if (!authHeader || authHeader !== `Bearer ${secretKey}`) {
      return NextResponse.json({ ok: false, error: "Unauthorized: Missing or invalid secret key" }, { status: 401 });
    }

    const result = await runJobProcessingCycle(25);
    return NextResponse.json({ ok: true, ...result });
  } catch (error: unknown) {
    return handleApiError(error, "Cron Job Process Error", { ok: false });
  }
}

// Support GET for standard Cloudflare Cron or Vercel Cron invocation
export async function GET(req: Request) {
  return POST(req);
}
