import "server-only";
import { Readable } from "node:stream";
import { getDriveClient, withDriveRetry } from "./google-drive.client";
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
