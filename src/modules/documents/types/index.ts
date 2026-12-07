export interface StudentDocumentRecord {
  id: string;
  student_id: string;
  title: string;
  document_type: string;
  url: string;
  storage_path?: string | null;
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
  isRequired?: boolean;
}

export interface StudentDocumentUpdateInput {
  docId: string;
  studentId: string;
  title: string;
  documentType: string;
  url: string;
  storagePath?: string;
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
