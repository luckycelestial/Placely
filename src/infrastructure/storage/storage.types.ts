import type { Readable } from "node:stream";

export const STORAGE_LIMITS = {
  avatar: {
    maxBytes: 2 * 1024 * 1024, // 2 MB
    allowedMimeTypes: ["image/jpeg", "image/png", "image/webp"],
    label: "JPEG, PNG, or WebP (max 2MB)",
  },
  resume: {
    maxBytes: 5 * 1024 * 1024, // 5 MB
    allowedMimeTypes: ["application/pdf"],
    label: "PDF only (max 5MB)",
  },
  document: {
    maxBytes: 5 * 1024 * 1024, // 5 MB
    allowedMimeTypes: [
      "application/pdf",
      "image/jpeg",
      "image/png",
      "application/msword",
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    ],
    label: "PDF, JPG, PNG, DOC, or DOCX (max 5MB)",
  },
} as const;

export type StorageCategory = keyof typeof STORAGE_LIMITS;

export type DriveFolderCategoryName =
  | "Resume"
  | "Academic Records"
  | "Certificates"
  | "Placement Documents"
  | "Profile";

export interface DriveFileMetadata {
  id: string;
  name: string;
  mimeType: string;
  size: number;
  parents: string[];
  createdTime?: string;
  modifiedTime?: string;
  md5Checksum?: string;
  trashed?: boolean;
}

export interface UploadStudentFileResult {
  driveFileId: string;
  parentFolderId: string;
  studentFolderId: string;
  originalFilename: string;
  mimeType: string;
  fileSize: number;
  category: StorageCategory;
  folderCategory: DriveFolderCategoryName;
  md5Checksum?: string;
}

export interface DownloadStudentFileResult {
  stream: Readable;
  metadata: DriveFileMetadata;
}

/**
 * Minimal Drive v3 client abstraction so tests can inject a mock Google Drive client
 * without hitting live Google APIs.
 */
export interface DriveFilesResource {
  list(params: Record<string, unknown>): Promise<{ data: { files?: Array<Record<string, unknown>> } }>;
  create(params: Record<string, unknown>): Promise<{ data: Record<string, unknown> }>;
  get(
    params: Record<string, unknown>,
    options?: Record<string, unknown>
  ): Promise<{ data: unknown }>;
  update(params: Record<string, unknown>): Promise<{ data: Record<string, unknown> }>;
  delete(params: Record<string, unknown>): Promise<{ data: unknown }>;
}

export interface DriveClientLike {
  files: DriveFilesResource;
}

/**
 * Validates file magic bytes against declared MIME type to prevent spoofed extensions.
 */
export function validateFileSignature(buffer: Buffer, mimeType: string): boolean {
  if (!buffer || buffer.length < 4) return false;

  if (mimeType === "application/pdf") {
    return buffer.subarray(0, 4).toString("ascii") === "%PDF";
  }
  if (mimeType === "image/png") {
    return (
      buffer[0] === 0x89 &&
      buffer[1] === 0x50 &&
      buffer[2] === 0x4e &&
      buffer[3] === 0x47
    );
  }
  if (mimeType === "image/jpeg") {
    return buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  }
  if (mimeType === "image/webp") {
    return (
      buffer.length >= 12 &&
      buffer.subarray(0, 4).toString("ascii") === "RIFF" &&
      buffer.subarray(8, 12).toString("ascii") === "WEBP"
    );
  }
  if (mimeType === "application/vnd.openxmlformats-officedocument.wordprocessingml.document") {
    // DOCX is a ZIP archive (PK\x03\x04)
    return buffer[0] === 0x50 && buffer[1] === 0x4b && buffer[2] === 0x03 && buffer[3] === 0x04;
  }
  if (mimeType === "application/msword") {
    // Legacy DOC OLE2 header (D0 CF 11 E0)
    return buffer[0] === 0xd0 && buffer[1] === 0xcf && buffer[2] === 0x11 && buffer[3] === 0xe0;
  }

  return false;
}
