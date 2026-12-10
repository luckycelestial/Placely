import "server-only";
import { google } from "googleapis";
import { getGoogleDriveConfig, type GoogleDriveConfig } from "./storage.config";
import type { DriveClientLike } from "./storage.types";

let cachedDriveClient: DriveClientLike | null = null;
let cachedConfigKey = "";

export class GoogleDriveQuotaError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "GoogleDriveQuotaError";
  }
}

export function resetDriveClientCache() {
  cachedDriveClient = null;
  cachedConfigKey = "";
}

/**
 * Returns an authenticated Google Drive v3 client (service account or OAuth2).
 * Accepts an optional override client for deterministic unit/integration testing.
 */
export function getDriveClient(overrideClient?: DriveClientLike): DriveClientLike {
  if (overrideClient) return overrideClient;

  const config = getGoogleDriveConfig();
  const configKey = `${config.authMode}:${config.rootFolderId}:${config.sharedDriveId || ""}:${config.serviceAccountEmail || config.oauthClientId || ""}`;

  if (cachedDriveClient && cachedConfigKey === configKey) {
    return cachedDriveClient;
  }

  const scopes = ["https://www.googleapis.com/auth/drive"];

  if (config.authMode === "service_account") {
    const auth = new google.auth.JWT({
      email: config.serviceAccountEmail,
      key: config.serviceAccountPrivateKey,
      scopes,
    });
    cachedDriveClient = google.drive({ version: "v3", auth }) as unknown as DriveClientLike;
  } else {
    const oauth2 = new google.auth.OAuth2(config.oauthClientId, config.oauthClientSecret);
    oauth2.setCredentials({ refresh_token: config.oauthRefreshToken });
    cachedDriveClient = google.drive({ version: "v3", auth: oauth2 }) as unknown as DriveClientLike;
  }

  cachedConfigKey = configKey;
  return cachedDriveClient;
}

/**
 * Obtains a short-lived Google OAuth2 access token server-side for initiating
 * resumable upload sessions without ever exposing refresh tokens or service credentials.
 */
export async function getDriveAccessToken(configOverride?: GoogleDriveConfig): Promise<string> {
  const config = configOverride ?? getGoogleDriveConfig();
  const scopes = ["https://www.googleapis.com/auth/drive"];

  if (config.authMode === "service_account") {
    const auth = new google.auth.JWT({
      email: config.serviceAccountEmail,
      key: config.serviceAccountPrivateKey,
      scopes,
    });
    const token = await auth.getAccessToken();
    const accessToken = typeof token === "string" ? token : token?.token;
    if (!accessToken) {
      throw new Error("Failed to obtain Google Drive service-account access token.");
    }
    return accessToken;
  }

  const oauth2 = new google.auth.OAuth2(config.oauthClientId, config.oauthClientSecret);
  oauth2.setCredentials({ refresh_token: config.oauthRefreshToken });
  const token = await oauth2.getAccessToken();
  const accessToken = typeof token === "string" ? token : token?.token;
  if (!accessToken) {
    throw new Error("Failed to obtain Google Drive OAuth2 access token.");
  }
  return accessToken;
}

/**
 * Builds Drive API `files.list` parameters with Shared Drive support when configured.
 */
export function buildDriveListParams(
  query: string,
  config: Pick<GoogleDriveConfig, "sharedDriveId">,
  fields = "files(id, name, mimeType, size, parents, md5Checksum, trashed)"
): Record<string, unknown> {
  const params: Record<string, unknown> = {
    q: query,
    fields,
    pageSize: 10,
    supportsAllDrives: true,
    includeItemsFromAllDrives: true,
  };

  if (config.sharedDriveId) {
    params.corpora = "drive";
    params.driveId = config.sharedDriveId;
  }

  return params;
}

function getHttpStatus(err: unknown): number | undefined {
  if (typeof err !== "object" || err === null) return undefined;
  const record = err as Record<string, unknown>;
  if (typeof record.status === "number") return record.status;
  if (typeof record.code === "number") return record.code;
  const response = record.response as Record<string, unknown> | undefined;
  if (response && typeof response.status === "number") return response.status;
  return undefined;
}

function getErrorReason(err: unknown): string {
  if (typeof err !== "object" || err === null) return "";
  const record = err as Record<string, unknown>;
  const errors = record.errors as Array<{ reason?: string }> | undefined;
  if (Array.isArray(errors) && errors[0]?.reason) return errors[0].reason;
  const response = record.response as { data?: { error?: { errors?: Array<{ reason?: string }> } } } | undefined;
  return response?.data?.error?.errors?.[0]?.reason || "";
}

function isRetryableDriveError(err: unknown): boolean {
  const reason = getErrorReason(err);
  if (reason === "storageQuotaExceeded") return false;
  if (reason === "rateLimitExceeded" || reason === "userRateLimitExceeded" || reason === "backendError") {
    return true;
  }
  const status = getHttpStatus(err);
  if (status === 429 || status === 500 || status === 502 || status === 503 || status === 504) {
    return true;
  }
  const msg = err instanceof Error ? err.message.toLowerCase() : "";
  return msg.includes("econnreset") || msg.includes("etimedout") || msg.includes("socket hang up");
}

/**
 * Executes a Google Drive API call with bounded exponential backoff on transient/rate-limit errors.
 */
export async function withDriveRetry<T>(
  operation: () => Promise<T>,
  maxAttempts = 4,
  baseDelayMs = 200
): Promise<T> {
  let attempt = 0;
  while (true) {
    attempt += 1;
    try {
      return await operation();
    } catch (err: unknown) {
      const reason = getErrorReason(err);
      if (reason === "storageQuotaExceeded") {
        throw new GoogleDriveQuotaError(
          "Google Drive storage quota exceeded. Ensure a Shared Drive or institution-owned OAuth account with available space is configured."
        );
      }
      if (attempt >= maxAttempts || !isRetryableDriveError(err)) {
        throw err;
      }
      const jitter = Math.floor(Math.random() * 50);
      const delayMs = Math.min(4000, baseDelayMs * Math.pow(2, attempt - 1) + jitter);
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }
}
