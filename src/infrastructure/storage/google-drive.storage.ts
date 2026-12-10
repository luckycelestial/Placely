import "server-only";
import { Readable } from "node:stream";
import { getDriveAccessToken, getDriveClient, withDriveRetry } from "./google-drive.client";
import { resolveStudentCategoryFolder, sanitizeFolderName } from "./folder-manager";
import { getGoogleDriveConfig, type GoogleDriveConfig, type GoogleDriveDeleteMode } from "./storage.config";
import type {
  DownloadStudentFileResult,
  DriveClientLike,
  DriveFileMetadata,
  StorageCategory,
  UploadStudentFileResult,
} from "./storage.types";

/**
 * Uploads a validated file buffer into the student's private Google Drive category folder.
 * Never assigns public sharing permissions.
 */
export async function uploadStudentFile(params: {
  studentId: string;
  category: StorageCategory;
  documentType?: string;
  originalFilename: string;
  mimeType: string;
  buffer: Buffer;
  driveOverride?: DriveClientLike;
  configOverride?: GoogleDriveConfig;
}): Promise<UploadStudentFileResult> {
  const drive = getDriveClient(params.driveOverride);
  const { studentFolderId, categoryFolderId, folderCategory } = await resolveStudentCategoryFolder({
    studentId: params.studentId,
    category: params.category,
    documentType: params.documentType,
    driveOverride: drive,
    configOverride: params.configOverride,
  });

  const safeFilename = sanitizeFolderName(params.originalFilename, "document");
  const bodyStream = Readable.from(params.buffer);

  const created = await withDriveRetry(() =>
    drive.files.create({
      requestBody: {
        name: safeFilename,
        parents: [categoryFolderId],
      },
      media: {
        mimeType: params.mimeType,
        body: bodyStream,
      },
      fields: "id, name, mimeType, size, parents, md5Checksum",
      supportsAllDrives: true,
    })
  );

  const driveFileId = String(created.data.id || "");
  if (!driveFileId) {
    throw new Error("Google Drive upload succeeded without returning a file ID.");
  }

  return {
    driveFileId,
    parentFolderId: categoryFolderId,
    studentFolderId,
    originalFilename: String(created.data.name || safeFilename),
    mimeType: String(created.data.mimeType || params.mimeType),
    fileSize: Number(created.data.size || params.buffer.length),
    category: params.category,
    folderCategory,
    md5Checksum: typeof created.data.md5Checksum === "string" ? created.data.md5Checksum : undefined,
  };
}

/**
 * Retrieves Drive file metadata for ownership, size, and MIME validation.
 */
export async function getFileMetadata(
  driveFileId: string,
  driveOverride?: DriveClientLike
): Promise<DriveFileMetadata> {
  const drive = getDriveClient(driveOverride);
  const res = await withDriveRetry(() =>
    drive.files.get({
      fileId: driveFileId,
      fields: "id, name, mimeType, size, parents, createdTime, modifiedTime, md5Checksum, trashed",
      supportsAllDrives: true,
    })
  );

  const d = res.data as Record<string, unknown>;
  return {
    id: String(d.id || driveFileId),
    name: String(d.name || "document"),
    mimeType: String(d.mimeType || "application/octet-stream"),
    size: Number(d.size || 0),
    parents: Array.isArray(d.parents) ? d.parents.map(String) : [],
    createdTime: typeof d.createdTime === "string" ? d.createdTime : undefined,
    modifiedTime: typeof d.modifiedTime === "string" ? d.modifiedTime : undefined,
    md5Checksum: typeof d.md5Checksum === "string" ? d.md5Checksum : undefined,
    trashed: Boolean(d.trashed),
  };
}

/**
 * Streams a private file from Google Drive for authorized backend download.
 */
export async function downloadStudentFile(
  driveFileId: string,
  driveOverride?: DriveClientLike
): Promise<DownloadStudentFileResult> {
  const drive = getDriveClient(driveOverride);
  const metadata = await getFileMetadata(driveFileId, drive);

  if (metadata.trashed) {
    throw new Error("Requested file has been deleted.");
  }

  const streamRes = await withDriveRetry(() =>
    drive.files.get(
      {
        fileId: driveFileId,
        alt: "media",
        supportsAllDrives: true,
      },
      { responseType: "stream" }
    )
  );

  return {
    stream: streamRes.data as Readable,
    metadata,
  };
}

/**
 * Deletes or trashes a file in Google Drive according to the configured retention policy.
 */
export async function deleteStudentFile(
  driveFileId: string,
  modeOverride?: GoogleDriveDeleteMode,
  driveOverride?: DriveClientLike,
  configOverride?: GoogleDriveConfig
): Promise<boolean> {
  const config = configOverride ?? getGoogleDriveConfig();
  const mode = modeOverride ?? config.deleteMode;
  const drive = getDriveClient(driveOverride);

  if (mode === "delete") {
    await withDriveRetry(() =>
      drive.files.delete({
        fileId: driveFileId,
        supportsAllDrives: true,
      })
    );
  } else {
    await withDriveRetry(() =>
      drive.files.update({
        fileId: driveFileId,
        requestBody: { trashed: true },
        supportsAllDrives: true,
      })
    );
  }

  return true;
}

/**
 * Replaces an existing student file safely: uploads the new file first, and only deletes
 * the old Drive file after the replacement succeeds.
 */
export async function replaceStudentFile(params: {
  oldDriveFileId?: string | null;
  studentId: string;
  category: StorageCategory;
  documentType?: string;
  originalFilename: string;
  mimeType: string;
  buffer: Buffer;
  driveOverride?: DriveClientLike;
  configOverride?: GoogleDriveConfig;
}): Promise<UploadStudentFileResult> {
  const uploaded = await uploadStudentFile(params);

  if (params.oldDriveFileId && params.oldDriveFileId !== uploaded.driveFileId) {
    await deleteStudentFile(
      params.oldDriveFileId,
      undefined,
      params.driveOverride,
      params.configOverride
    ).catch((err) => {
      console.warn(`[GoogleDrive] Non-fatal cleanup failure for old file '${params.oldDriveFileId}':`, err);
    });
  }

  return uploaded;
}

/**
 * Initiates a Google Drive resumable upload session server-side and returns the
 * single-use upload URI. Never exposes OAuth tokens or service credentials.
 */
export async function createResumableUploadSession(params: {
  studentId: string;
  category: StorageCategory;
  documentType?: string;
  originalFilename: string;
  mimeType: string;
  fileSize: number;
  origin?: string;
  driveOverride?: DriveClientLike;
  configOverride?: GoogleDriveConfig;
  accessTokenOverride?: string;
  fetchImpl?: typeof fetch;
}): Promise<{
  uploadUrl: string;
  studentFolderId: string;
  parentFolderId: string;
  folderCategory: UploadStudentFileResult["folderCategory"];
  safeFilename: string;
}> {
  const drive = getDriveClient(params.driveOverride);
  const { studentFolderId, categoryFolderId, folderCategory } = await resolveStudentCategoryFolder({
    studentId: params.studentId,
    category: params.category,
    documentType: params.documentType,
    driveOverride: drive,
    configOverride: params.configOverride,
  });

  const safeFilename = sanitizeFolderName(params.originalFilename, "document");
  const accessToken = params.accessTokenOverride ?? (await getDriveAccessToken(params.configOverride));
  const doFetch = params.fetchImpl ?? fetch;

  const headers: Record<string, string> = {
    Authorization: `Bearer ${accessToken}`,
    "Content-Type": "application/json; charset=UTF-8",
    "X-Upload-Content-Type": params.mimeType,
    "X-Upload-Content-Length": String(params.fileSize),
  };
  if (params.origin) {
    headers.Origin = params.origin;
  }

  const res = await doFetch(
    "https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&supportsAllDrives=true",
    {
      method: "POST",
      headers,
      body: JSON.stringify({
        name: safeFilename,
        parents: [categoryFolderId],
      }),
      signal: AbortSignal.timeout(15_000),
    }
  );

  if (!res.ok) {
    throw new Error(`Failed to initiate Google Drive resumable upload (HTTP ${res.status}).`);
  }

  const uploadUrl = res.headers.get("location") || "";
  if (!uploadUrl.startsWith("https://www.googleapis.com/upload/drive/v3/files")) {
    throw new Error("Google Drive returned an invalid resumable upload URL.");
  }

  return {
    uploadUrl,
    studentFolderId,
    parentFolderId: categoryFolderId,
    folderCategory,
    safeFilename,
  };
}

/**
 * Reads up to `maxBytes` from the beginning of a Drive file for server-side magic-byte validation.
 */
export async function readDriveFileHeaderBytes(
  driveFileId: string,
  maxBytes = 64,
  driveOverride?: DriveClientLike
): Promise<Buffer> {
  const drive = getDriveClient(driveOverride);
  const streamRes = await withDriveRetry(() =>
    drive.files.get(
      {
        fileId: driveFileId,
        alt: "media",
        supportsAllDrives: true,
      },
      {
        responseType: "stream",
        headers: { Range: `bytes=0-${Math.max(0, maxBytes - 1)}` },
      }
    )
  );

  const stream = streamRes.data as Readable;
  const chunks: Buffer[] = [];
  let total = 0;

  return await new Promise<Buffer>((resolve, reject) => {
    stream.on("data", (chunk: Buffer | Uint8Array | string) => {
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      chunks.push(buf);
      total += buf.length;
      if (total >= maxBytes) {
        stream.destroy();
        resolve(Buffer.concat(chunks).subarray(0, maxBytes));
      }
    });
    stream.on("end", () => {
      resolve(Buffer.concat(chunks).subarray(0, maxBytes));
    });
    stream.on("close", () => {
      resolve(Buffer.concat(chunks).subarray(0, maxBytes));
    });
    stream.on("error", (err) => {
      if (total > 0) {
        resolve(Buffer.concat(chunks).subarray(0, maxBytes));
      } else {
        reject(err);
      }
    });
  });
}
