import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { handleApiError } from "@/shared/errors/api-error";
import { checkRateLimit, getClientIp, rateLimitExceededResponse } from "@/shared/security/rate-limit";
import { syncStudentsFromSheet } from "@/modules/students/server";

const sheetSyncPayloadSchema = z.object({
  students: z
    .array(z.record(z.string(), z.unknown()))
    .min(1, "At least 1 student record is required.")
    .max(500, "Maximum 500 student records allowed per sync batch."),
});

function timingSafeEquals(a: string, b: string): boolean {
  const hashA = crypto.createHash("sha256").update(a).digest();
  const hashB = crypto.createHash("sha256").update(b).digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

export async function POST(req: Request) {
  try {
    const rl = checkRateLimit({ key: `sheet-sync:${getClientIp(req)}`, limit: 10, windowMs: 60_000 });
    if (!rl.allowed) return rateLimitExceededResponse(rl.retryAfterSeconds);

    const apiKey = req.headers.get("x-api-key");
    const configuredKey = process.env.SHEET_SYNC_API_KEY;

    if (!configuredKey || configuredKey === "dev-sheet-sync-key-12345") {
      console.error("[Sheet Sync Security] SHEET_SYNC_API_KEY is not securely configured.");
      return NextResponse.json(
        { success: false, error: "Endpoint disabled: Missing secure API key." },
        { status: 503 }
      );
    }

    if (!apiKey || !timingSafeEquals(apiKey, configuredKey)) {
      return NextResponse.json(
        { success: false, error: "Unauthorized: Invalid or missing API key" },
        { status: 401 }
      );
    }

    const rawBody = await req.json();
    const parsed = sheetSyncPayloadSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        {
          success: false,
          error: parsed.error.issues[0]?.message || "Invalid payload: 'students' must be a bounded array.",
        },
        { status: 400 }
      );
    }

    const results = await syncStudentsFromSheet(parsed.data.students);

    return NextResponse.json({
      success: true,
      count: results.length,
      message: `Successfully synced ${results.length} student records from Google Sheet to PostgreSQL.`,
      data: results,
    });
  } catch (error: unknown) {
    return handleApiError(error, "Sheet Sync Error");
  }
}
