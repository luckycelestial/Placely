export const PRIVACY_POLICY_VERSION = "2026-12-09";
export const TERMS_VERSION = "2026-12-09";
export const OPTIONAL_ANALYTICS_VERSION = "2026-12-09";

export const POLICY_VERSIONS = {
  privacy_notice: PRIVACY_POLICY_VERSION,
  terms_of_service: TERMS_VERSION,
  optional_analytics: OPTIONAL_ANALYTICS_VERSION,
} as const;

export interface RetentionRule {
  category: string;
  label: string;
  purpose: string;
  retentionCriteria: string;
  deletionBehavior: string;
  requiresInstitutionalDecision: boolean;
  automatedCleanupImplemented: boolean;
}

export const DATA_RETENTION_SCHEDULE: readonly RetentionRule[] = [
  {
    category: "auth_and_session",
    label: "Authentication & Session Tokens",
    purpose: "Authenticate Google OAuth sessions and maintain secure HttpOnly access/refresh cookies.",
    retentionCriteria: "Access token cookie expires per Supabase JWT lifetime (~1 hour); refresh cookie expires after 30 days or immediately on sign-out/revocation.",
    deletionBehavior: "Cleared on logout (DELETE /api/auth/session) or when refresh token is revoked/expired.",
    requiresInstitutionalDecision: false,
    automatedCleanupImplemented: true,
  },
  {
    category: "student_profile_and_contact",
    label: "Student Personal, Contact & Preference Data",
    purpose: "Maintain student contact details, professional links, coding counts, and placement preferences.",
    retentionCriteria: "Retained while the student account is active or until an approved erasure request is completed. Institutional graduation/alumni retention period to be confirmed by Sri Eshwar College of Engineering (SECE).",
    deletionBehavior: "Anonymized/cleared upon completed erasure request (contact fields, DOB, gender, links, notes, projects).",
    requiresInstitutionalDecision: true,
    automatedCleanupImplemented: false,
  },
  {
    category: "student_documents_and_drive",
    label: "Resumes & Verification Documents (Google Drive + Metadata)",
    purpose: "Store student resumes and academic credentials for placement verification and drive applications.",
    retentionCriteria: "Retained during active placement cycle and subject to institutional retention policy for verified records.",
    deletionBehavior: "StudentDocument metadata and linked Google Drive files are deleted upon completed erasure request, subject to institutional review.",
    requiresInstitutionalDecision: true,
    automatedCleanupImplemented: false,
  },
  {
    category: "academic_and_placement_records",
    label: "Applications, Offers, Round Results & Placement History",
    purpose: "Maintain verifiable institutional placement records, eligibility history, and offer compliance.",
    retentionCriteria: "Retained for institutional audit, accreditation, and placement reporting; specific archival duration must be set by Sri Eshwar College of Engineering (SECE).",
    deletionBehavior: "Retained (not cascade-deleted) on account erasure; linked student profile is soft-deleted and anonymized.",
    requiresInstitutionalDecision: true,
    automatedCleanupImplemented: false,
  },
  {
    category: "notifications_and_jobs",
    label: "Read Notifications & Completed Background Jobs",
    purpose: "Deliver placement alerts and process asynchronous system tasks.",
    retentionCriteria: "Read notifications older than 90 days and completed/failed background jobs older than 30 days.",
    deletionBehavior: "Safe automated cleanup via purgeExpiredTransientRecords.",
    requiresInstitutionalDecision: false,
    automatedCleanupImplemented: true,
  },
  {
    category: "audit_and_consent_records",
    label: "Audit Logs, Consent Records & Erasure Requests",
    purpose: "Demonstrate accountability, security traceability, and proof of consent/erasure processing.",
    retentionCriteria: "Minimal metadata retained for security and compliance accountability; institutional retention duration to be confirmed by Sri Eshwar College of Engineering (SECE).",
    deletionBehavior: "Retained as minimal non-sensitive audit metadata without logging exported payloads.",
    requiresInstitutionalDecision: true,
    automatedCleanupImplemented: false,
  },
] as const;
