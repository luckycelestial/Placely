import { NextResponse } from "next/server";
import { syncStudentsFromSheet } from "@/modules/students/server";

export async function POST(req: Request) {
  try {
    const apiKey = req.headers.get("x-api-key");
    const configuredKey = process.env.SHEET_SYNC_API_KEY;

    if (!configuredKey || configuredKey === "dev-sheet-sync-key-12345") {
      console.error("[Sheet Sync Security] SHEET_SYNC_API_KEY is not securely configured.");
      return NextResponse.json(
        { error: "Endpoint disabled: Missing secure API key." },
        { status: 503 }
      );
    }

    if (!apiKey || apiKey !== configuredKey) {
      return NextResponse.json(
        { error: "Unauthorized: Invalid or missing API key" },
        { status: 401 }
      );
    }

    const body = await req.json();
    const { students } = body;

    if (!Array.isArray(students)) {
      return NextResponse.json(
        { error: "Invalid payload: 'students' must be an array" },
        { status: 400 }
      );
    }

    const results = await syncStudentsFromSheet(students);

    return NextResponse.json({
      success: true,
      count: results.length,
      message: `Successfully synced ${results.length} student records from Google Sheet to local PostgreSQL!`,
      data: results,
    });
  } catch (error: unknown) {
    console.error("Sheet sync error:", error);
    const errorMessage = error instanceof Error ? error.message : "Failed to sync sheet data";
    return NextResponse.json(
      { error: errorMessage },
      { status: 500 }
    );
  }
}
