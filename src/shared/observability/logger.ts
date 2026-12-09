import crypto from "node:crypto";

export type LogSeverity = "info" | "warn" | "error";

export interface StructuredLogEntry {
  timestamp: string;
  severity: LogSeverity;
  operation: string;
  correlationId?: string;
  route?: string;
  action?: string;
  userId?: string;
  durationMs?: number;
  statusCode?: number;
  error?: {
    name: string;
    message: string;
    code?: string;
  };
  meta?: Record<string, unknown>;
}

const SENSITIVE_KEY_PATTERN =
  /(password|passcode|secret|token|cookie|authorization|otp|api_?key|private_?key|credential|email|phone|address|resume|document_?content)/i;

const JWT_OR_BEARER_PATTERN = /\b(Bearer\s+[A-Za-z0-9\-._~+/]+=*|eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,})\b/gi;

export function sanitizeString(value: string): string {
  return value.replace(JWT_OR_BEARER_PATTERN, "[REDACTED_TOKEN]").slice(0, 500);
}

export function sanitizeLogValue(value: unknown, depth = 0): unknown {
  if (depth > 3) return "[TRUNCATED]";
  if (value === null || value === undefined) return value;
  if (typeof value === "string") return sanitizeString(value);
  if (typeof value === "number" || typeof value === "boolean") return value;
  if (Array.isArray(value)) {
    return value.slice(0, 10).map((item) => sanitizeLogValue(item, depth + 1));
  }
  if (typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>).slice(0, 25)) {
      if (SENSITIVE_KEY_PATTERN.test(k)) {
        out[k] = "[REDACTED]";
      } else {
        out[k] = sanitizeLogValue(v, depth + 1);
      }
    }
    return out;
  }
  return String(value);
}

export function sanitizeErrorForLog(error: unknown): {
  name: string;
  message: string;
  code?: string;
} {
  if (error instanceof Error) {
    const code =
      "code" in error && typeof (error as { code?: unknown }).code === "string"
        ? (error as { code: string }).code
        : undefined;
    return {
      name: error.name,
      message: sanitizeString(error.message),
      ...(code ? { code } : {}),
    };
  }
  return {
    name: "UnknownError",
    message: sanitizeString(String(error)),
  };
}

export function extractCorrelationId(req?: Request): string {
  if (req) {
    const headerId = req.headers.get("x-request-id") || req.headers.get("cf-ray");
    if (headerId && headerId.trim().length > 0 && headerId.length <= 128) {
      return headerId.trim();
    }
  }
  return crypto.randomUUID();
}

export function logStructured(entry: Omit<StructuredLogEntry, "timestamp">): void {
  try {
    const payload: StructuredLogEntry = {
      timestamp: new Date().toISOString(),
      ...entry,
      ...(entry.meta ? { meta: sanitizeLogValue(entry.meta) as Record<string, unknown> } : {}),
    };
    const serialized = JSON.stringify(payload);
    if (entry.severity === "error") {
      console.error(serialized);
    } else if (entry.severity === "warn") {
      console.warn(serialized);
    } else {
      console.info(serialized);
    }
  } catch {
    // Logging must never crash request handling
  }
}
