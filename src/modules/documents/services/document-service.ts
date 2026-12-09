import 'server-only';
import { getSystemSettings, getSettingByKey, updateSettingByKey } from '@/modules/administration/server';
import {
  findStudentDocumentsByStudentId,
  upsertStudentDocumentRecord,
  deleteStudentDocumentById,
  findAllStudentDocuments,
  updateStudentDocumentVerificationById,
  reviewStudentDocumentAtomic,
  findStudentContextForDocuments,
  insertStudentDocumentsBatch,
  insertSingleStudentDocument,
  updateStudentDocumentOwnedByStudent,
  syncResumeUrlOnProfile,
  findAdminDocumentsOverviewData,
  deleteNoticeById,
  deleteStudentDocumentsByTitle,
  insertDocumentRequestNotice,
  updateDocumentRequestNoticeById,
} from '../repositories/document-repo';
import type {
  StudentDocumentCreateInput,
  StudentDocumentUpdateInput,
  BroadcastDocumentRequestInput,
} from '../types';

export async function getStudentDocuments(studentId: string) {
  return findStudentDocumentsByStudentId(studentId);
}

const VERIFICATION_METADATA_KEYS = [
  'verification_status',
  'verificationStatus',
  'verified_by',
  'verifiedBy',
  'verified_at',
  'verifiedAt',
  'remarks',
  'reviewer_id',
  'reviewerId',
];

export function stripDocumentVerificationMetadata(payload: Record<string, unknown>): Record<string, unknown> {
  const safePayload: Record<string, unknown> = { ...payload };
  for (const key of VERIFICATION_METADATA_KEYS) {
    delete safePayload[key];
  }
  safePayload.verification_status = 'pending';
  return safePayload;
}

export async function upsertStudentDocument(
  payload: Record<string, unknown>,
  options?: { allowVerificationStatus?: boolean }
) {
  const allowVerificationStatus = options?.allowVerificationStatus === true;
  const safePayload = allowVerificationStatus
    ? { ...payload, verification_status: payload.verification_status || 'pending' }
    : stripDocumentVerificationMetadata(payload);

  return upsertStudentDocumentRecord(safePayload, { allowVerificationStatus });
}

export async function deleteStudentDocument(id: string) {
  return deleteStudentDocumentById(id);
}

export async function getAllStudentDocuments() {
  return findAllStudentDocuments();
}

export async function updateStudentDocumentVerification(id: string, status: string) {
  return updateStudentDocumentVerificationById(id, status);
}

export async function reviewStudentDocument(params: {
  documentId: string;
  status: 'verified' | 'rejected' | 'pending';
  remarks?: string;
  reviewerId?: string;
}) {
  return reviewStudentDocumentAtomic(params);
}

export async function getStudentDocumentsOverview(studentId: string) {
  const [context, settings, deletedDefaults] = await Promise.all([
    findStudentContextForDocuments(studentId),
    getSystemSettings(),
    getSettingByKey<string[]>('deleted_default_documents', []),
  ]);

  return {
    ...context,
    settings,
    deletedDefaults,
  };
}

export async function seedStudentDefaultDocuments(
  studentId: string,
  docs: Array<{
    title: string;
    document_type: string;
    url: string;
    storage_path?: string;
    is_required?: boolean;
  }>
) {
  const payload = docs.map((d) => ({
    student_id: studentId,
    title: d.title,
    document_type: d.document_type,
    url: d.url,
    storage_path: d.storage_path || '',
    is_required: Boolean(d.is_required),
    verification_status: 'pending',
  }));
  return insertStudentDocumentsBatch(payload);
}

export async function createStudentDocumentEntry(input: StudentDocumentCreateInput) {
  const created = await insertSingleStudentDocument({
    student_id: input.studentId,
    title: input.title.trim(),
    document_type: input.documentType,
    url: input.url,
    storage_path: input.storagePath || input.driveFileId || '',
    drive_file_id: input.driveFileId || null,
    parent_folder_id: input.parentFolderId || null,
    original_filename: input.originalFilename || null,
    mime_type: input.mimeType || null,
    file_size: input.fileSize ?? null,
    category: input.category || null,
    uploaded_by_user_id: input.uploadedByUserId || null,
    storage_provider: input.storageProvider || (input.driveFileId ? 'google_drive' : 'link'),
    is_required: Boolean(input.isRequired),
    verification_status: 'pending',
  });

  if (input.documentType === 'Resume' && input.url) {
    await syncResumeUrlOnProfile(input.studentId, input.url);
  }

  return created;
}

export async function updateStudentDocumentEntry(input: StudentDocumentUpdateInput) {
  const docPayload = {
    title: input.title.trim(),
    document_type: input.documentType,
    url: input.url,
    storage_path: input.storagePath || input.driveFileId || '',
    drive_file_id: input.driveFileId || null,
    parent_folder_id: input.parentFolderId || null,
    original_filename: input.originalFilename || null,
    mime_type: input.mimeType || null,
    file_size: input.fileSize ?? null,
    category: input.category || null,
    uploaded_by_user_id: input.uploadedByUserId || null,
    storage_provider: input.storageProvider || (input.driveFileId ? 'google_drive' : 'link'),
    is_required: Boolean(input.isRequired),
    verification_status: 'pending',
  };

  const result = input.isVirtual
    ? await insertSingleStudentDocument({ student_id: input.studentId, ...docPayload })
    : await updateStudentDocumentOwnedByStudent(input.docId, input.studentId, docPayload);

  if (input.documentType === 'Resume' && input.url) {
    await syncResumeUrlOnProfile(input.studentId, input.url);
  }

  return result;
}

export async function getAdminDocumentsOverview() {
  const [overview, deletedDefaults] = await Promise.all([
    findAdminDocumentsOverviewData(),
    getSettingByKey<string[]>('deleted_default_documents', []),
  ]);

  return {
    ...overview,
    deletedDefaults,
  };
}

export async function adminDeleteDocumentGroup(params: { title: string; noticeId?: string }) {
  const { title, noticeId } = params;

  if (noticeId) {
    await deleteNoticeById(noticeId);
  } else {
    const deletedDefaults = await getSettingByKey<string[]>('deleted_default_documents', []);
    const lowerTitle = title.toLowerCase();
    if (!deletedDefaults.includes(lowerTitle)) {
      await updateSettingByKey('deleted_default_documents', [...deletedDefaults, lowerTitle]);
    }
  }

  await deleteStudentDocumentsByTitle(title);
  return { success: true };
}

export async function adminBroadcastDocumentRequest(input: BroadcastDocumentRequestInput) {
  const content = `[Category: ${input.category}] [Audience: ${input.batch} | ${input.group}] [Priority: ${input.priority}] ${input.description.trim()}`;
  return insertDocumentRequestNotice({
    title: `[Document Request] ${input.title.trim()}`,
    content,
    isPinned: true,
  });
}

export async function adminUpdateDocumentRequest(params: {
  noticeId: string;
  input: BroadcastDocumentRequestInput;
}) {
  const { noticeId, input } = params;
  const content = `[Category: ${input.category}] [Audience: ${input.batch} | ${input.group}] [Priority: ${input.priority}] ${input.description.trim()}`;
  return updateDocumentRequestNoticeById(noticeId, {
    title: `[Document Request] ${input.title.trim()}`,
    content,
  });
}
