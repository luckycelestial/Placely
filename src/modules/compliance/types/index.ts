export type ConsentPolicyType =
  | "privacy_notice"
  | "terms_of_service"
  | "optional_analytics";

export type ConsentCategory =
  | "notice_acknowledgement"
  | "contractual"
  | "optional";

export type ErasureStatus =
  | "pending"
  | "under_review"
  | "approved"
  | "completing"
  | "rejected"
  | "completed";

export type ExternalOperationStatus =
  | "pending"
  | "completed"
  | "failed_retryable"
  | "failed_permanent"
  | "resolved_manually";

export interface ErasureExternalOperationDTO {
  id: string;
  operationType: string;
  status: ExternalOperationStatus;
  attempts: number;
  maxAttempts: number;
  lastAttemptAt: string | null;
  nextRetryAt: string | null;
  lastError: string | null;
  resolutionNotes: string | null;
  completedAt: string | null;
}

export interface ConsentRecordDTO {
  id: string;
  policyType: ConsentPolicyType;
  policyVersion: string;
  consentCategory: ConsentCategory;
  granted: boolean;
  acceptedAt: string;
  revokedAt: string | null;
}

export interface ConsentStatusSummary {
  currentVersions: {
    privacy_notice: string;
    terms_of_service: string;
    optional_analytics: string;
  };
  privacyAccepted: boolean;
  termsAccepted: boolean;
  optionalAnalyticsGranted: boolean;
  requiresRenewal: boolean;
  records: ConsentRecordDTO[];
}

export interface ErasureRequestDTO {
  id: string;
  userId: string;
  studentId: string | null;
  status: ErasureStatus;
  reason: string | null;
  scope: string;
  requestedAt: string;
  reviewedByUserId: string | null;
  reviewedAt: string | null;
  reviewNotes: string | null;
  completedAt: string | null;
  retentionSummary: Record<string, unknown> | null;
  studentName?: string | null;
  registerNumber?: string | null;
  department?: string | null;
  externalOps?: ErasureExternalOperationDTO[];
}

export interface StudentDataExportDTO {
  exportedAt: string;
  exportFormat: "application/json";
  policyVersions: {
    privacy_notice: string;
    terms_of_service: string;
  };
  account: {
    id: string;
    name: string;
    email: string;
    phone: string | null;
    role: string;
    status: string;
    createdAt: string;
  };
  student: Record<string, unknown> | null;
  profile: Record<string, unknown> | null;
  projects: Array<Record<string, unknown>>;
  documents: Array<Record<string, unknown>>;
  applications: Array<Record<string, unknown>>;
  offers: Array<Record<string, unknown>>;
  consents: ConsentRecordDTO[];
  erasureRequests: ErasureRequestDTO[];
}
