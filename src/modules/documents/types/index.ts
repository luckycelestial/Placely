export interface StudentDocumentRecord {
  id: string;
  student_id: string;
  title: string;
  document_type: string;
  url: string;
  storage_path?: string | null;
  drive_file_id?: string | null;
  parent_folder_id?: string | null;
  original_filename?: string | null;
  mime_type?: string | null;
  file_size?: number | null;
  category?: string | null;
  storage_provider?: string | null;
  is_required?: boolean;
  verification_status: string;
  remarks?: string | null;
  updated_at?: string;
}

export interface StudentDocumentCreateInput {
  studentId: string;
  title: string;
  documentType: string;
  url: string;
  storagePath?: string;
  driveFileId?: string;
  parentFolderId?: string;
  originalFilename?: string;
  mimeType?: string;
  fileSize?: number;
  category?: string;
  uploadedByUserId?: string;
  storageProvider?: string;
  isRequired?: boolean;
}

export interface StudentDocumentUpdateInput {
  docId: string;
  studentId: string;
  title: string;
  documentType: string;
  url: string;
  storagePath?: string;
  driveFileId?: string;
  parentFolderId?: string;
  originalFilename?: string;
  mimeType?: string;
  fileSize?: number;
  category?: string;
  uploadedByUserId?: string;
  storageProvider?: string;
  isRequired?: boolean;
  isVirtual?: boolean;
}

export interface BroadcastDocumentRequestInput {
  title: string;
  category: string;
  description: string;
  priority: 'Urgent' | 'Informational' | 'Reminder';
  batch: string;
  group: string;
}
