import "server-only";

export {
  PRIVACY_POLICY_VERSION,
  TERMS_VERSION,
  OPTIONAL_ANALYTICS_VERSION,
  POLICY_VERSIONS,
  DATA_RETENTION_SCHEDULE,
  type RetentionRule,
} from "./constants/policies";

export type {
  ConsentPolicyType,
  ConsentCategory,
  ErasureStatus,
  ConsentRecordDTO,
  ConsentStatusSummary,
  ErasureRequestDTO,
  StudentDataExportDTO,
} from "./types";

export {
  getMyConsentStatus,
  recordMyConsent,
  assertRequiredStudentConsent,
  exportMyPersonalData,
  submitMyErasureRequest,
  getMyErasureRequests,
  getAdminErasureRequests,
  reviewErasureRequest,
  retryErasureExternalOperations,
  resolveErasureExternalOperation,
  processDueErasureOperations,
  runTransientRetentionCleanup,
} from "./services/compliance-service";

export type {
  ExternalOperationStatus,
  ErasureExternalOperationDTO,
} from "./types";
