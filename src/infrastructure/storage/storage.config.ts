import "server-only";

export type GoogleDriveAuthMode = "service_account" | "oauth";
export type GoogleDriveDeleteMode = "trash" | "delete";

export interface GoogleDriveConfig {
  authMode: GoogleDriveAuthMode;
  rootFolderId: string;
  sharedDriveId?: string;
  serviceAccountEmail?: string;
  serviceAccountPrivateKey?: string;
  oauthClientId?: string;
  oauthClientSecret?: string;
  oauthRefreshToken?: string;
  deleteMode: GoogleDriveDeleteMode;
  defaultInstitutionName: string;
}

export class StorageConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "StorageConfigError";
  }
}

/**
 * Loads and validates Google Drive configuration from server environment variables.
 * Fails securely when required credentials are missing.
 */
export function getGoogleDriveConfig(): GoogleDriveConfig {
  const authModeRaw = (process.env.GOOGLE_DRIVE_AUTH_MODE || "service_account").trim().toLowerCase();
  if (authModeRaw !== "service_account" && authModeRaw !== "oauth") {
    throw new StorageConfigError(
      `Invalid GOOGLE_DRIVE_AUTH_MODE '${authModeRaw}'. Expected 'service_account' or 'oauth'.`
    );
  }
  const authMode: GoogleDriveAuthMode = authModeRaw;

  const sharedDriveId = process.env.GOOGLE_DRIVE_SHARED_DRIVE_ID?.trim() || undefined;
  const rootFolderId = (process.env.GOOGLE_DRIVE_ROOT_FOLDER_ID || sharedDriveId || "").trim();

  if (!rootFolderId) {
    throw new StorageConfigError(
      "GOOGLE_DRIVE_ROOT_FOLDER_ID (or GOOGLE_DRIVE_SHARED_DRIVE_ID) is required for Google Drive storage."
    );
  }

  const deleteModeRaw = (process.env.GOOGLE_DRIVE_DELETE_MODE || "trash").trim().toLowerCase();
  const deleteMode: GoogleDriveDeleteMode = deleteModeRaw === "delete" ? "delete" : "trash";
  const defaultInstitutionName = (process.env.PLACELY_INSTITUTION_NAME || "SECE").trim();

  if (authMode === "service_account") {
    const email = process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL?.trim();
    const rawKey = process.env.GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY?.trim();

    if (!email || !rawKey) {
      throw new StorageConfigError(
        "Missing Google Drive service account credentials (GOOGLE_SERVICE_ACCOUNT_EMAIL, GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY)."
      );
    }

    const privateKey = rawKey.replace(/\\n/g, "\n");
    return {
      authMode,
      rootFolderId,
      sharedDriveId,
      serviceAccountEmail: email,
      serviceAccountPrivateKey: privateKey,
      deleteMode,
      defaultInstitutionName,
    };
  }

  const clientId = process.env.GOOGLE_CLIENT_ID?.trim();
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET?.trim();
  const refreshToken = process.env.GOOGLE_REFRESH_TOKEN?.trim();

  if (!clientId || !clientSecret || !refreshToken) {
    throw new StorageConfigError(
      "Missing Google Drive OAuth credentials (GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, GOOGLE_REFRESH_TOKEN)."
    );
  }

  return {
    authMode,
    rootFolderId,
    sharedDriveId,
    oauthClientId: clientId,
    oauthClientSecret: clientSecret,
    oauthRefreshToken: refreshToken,
    deleteMode,
    defaultInstitutionName,
  };
}
