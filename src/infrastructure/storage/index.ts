import 'server-only';

export {
  STORAGE_LIMITS,
  validateFileSignature,
  type StorageCategory,
  type DriveFolderCategoryName,
  type DriveFileMetadata,
  type UploadStudentFileResult,
  type DownloadStudentFileResult,
  type DriveClientLike,
  type DriveFilesResource,
} from './storage.types';

export {
  getGoogleDriveConfig,
  StorageConfigError,
  type GoogleDriveAuthMode,
  type GoogleDriveDeleteMode,
  type GoogleDriveConfig,
} from './storage.config';

export {
  getDriveClient,
  getDriveAccessToken,
  withDriveRetry,
  buildDriveListParams,
  resetDriveClientCache,
  GoogleDriveQuotaError,
} from './google-drive.client';

export {
  sanitizeFolderName,
  getBatchFolderLabel,
  mapCategoryToFolderName,
  getOrCreateInstitutionFolder,
  getOrCreateDepartmentFolder,
  getOrCreateBatchFolder,
  getOrCreateStudentFolder,
  getOrCreateCategoryFolder,
  resolveStudentCategoryFolder,
  moveStudentFolder,
} from './folder-manager';

export {
  uploadStudentFile,
  downloadStudentFile,
  deleteStudentFile,
  replaceStudentFile,
  getFileMetadata,
  createResumableUploadSession,
  readDriveFileHeaderBytes,
} from './google-drive.storage';

export {
  signUploadTicket,
  verifyUploadTicket,
  type UploadTicketPayload,
} from './upload-ticket';
