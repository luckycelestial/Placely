import 'server-only';

export type {
  StudentDocumentRecord,
  StudentDocumentCreateInput,
  StudentDocumentUpdateInput,
  BroadcastDocumentRequestInput,
} from './types';

export {
  getStudentDocuments,
  upsertStudentDocument,
  deleteStudentDocument,
  getAllStudentDocuments,
  updateStudentDocumentVerification,
  reviewStudentDocument,
  getStudentDocumentsOverview,
  seedStudentDefaultDocuments,
  createStudentDocumentEntry,
  updateStudentDocumentEntry,
  getAdminDocumentsOverview,
  adminDeleteDocumentGroup,
  adminBroadcastDocumentRequest,
  adminUpdateDocumentRequest,
} from './services/document-service';
