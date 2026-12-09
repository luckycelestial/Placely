import { NextResponse } from "next/server";
import { logStructured, sanitizeErrorForLog } from "@/shared/observability/logger";

/**
 * Standardized application error with HTTP status code and optional machine-readable code.
 */
export class AppError extends Error {
  public readonly statusCode: number;
  public readonly code: string;
  public readonly details?: unknown;

  constructor(message: string, statusCode = 500, code = "INTERNAL_ERROR", details?: unknown) {
    super(message);
    this.name = "AppError";
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
}

function getPrismaErrorStatus(error: unknown): { status: number; code: string; message: string } | null {
  if (typeof error !== "object" || error === null || !("code" in error)) return null;
  const code = String((error as { code: unknown }).code);
  if (code === "P2002") {
    return { status: 409, code: "CONFLICT", message: "A record with this unique value already exists." };
  }
  if (code === "P2025") {
    return { status: 404, code: "NOT_FOUND", message: "Requested record was not found." };
  }
  if (code === "P2003") {
    return { status: 400, code: "INVALID_REFERENCE", message: "Invalid reference to a related record." };
  }
  return null;
}

/**
 * Centralized API route error handler.
 * Normalizes AppError, Prisma errors, malformed JSON, and unexpected errors into consistent JSON responses.
 */
export function handleApiError(
  error: unknown,
  context: string,
  extraPayload: Record<string, unknown> = {}
) {
  logStructured({
    severity: error instanceof AppError && error.statusCode < 500 ? "warn" : "error",
    operation: context,
    statusCode:
      error instanceof AppError
        ? error.statusCode
        : error instanceof SyntaxError
          ? 400
          : getPrismaErrorStatus(error)?.status ?? 500,
    error: sanitizeErrorForLog(error),
  });

  if (error instanceof AppError) {
    return NextResponse.json(
      { success: false, error: error.message, code: error.code, ...extraPayload },
      { status: error.statusCode }
    );
  }

  if (error instanceof SyntaxError) {
    return NextResponse.json(
      { success: false, error: "Invalid JSON request body.", code: "INVALID_JSON", ...extraPayload },
      { status: 400 }
    );
  }

  const prismaMapped = getPrismaErrorStatus(error);
  if (prismaMapped) {
    return NextResponse.json(
      { success: false, error: prismaMapped.message, code: prismaMapped.code, ...extraPayload },
      { status: prismaMapped.status }
    );
  }

  return NextResponse.json(
    { success: false, error: "Internal server error.", code: "INTERNAL_ERROR", ...extraPayload },
    { status: 500 }
  );
}
