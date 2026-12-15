import "server-only";
import { isPrivilegedStaffRole, type AuthenticatedUser } from "../types";
import { sanitizeStudentProfilePayload } from "@/modules/students/server";
import { stripDocumentVerificationMetadata } from "@/modules/documents/server";

export const BOT_PROTECTED_ACTIONS: Record<string, string> = {};

export type RoleRequirement = "admin" | "staff" | "student" | "authenticated" | "public";

export interface ActionPolicy {
  role: RoleRequirement;
  ownership?: (user: AuthenticatedUser, args: any[]) => boolean | Promise<boolean>;
  sanitizeArgs?: (user: AuthenticatedUser, args: any[]) => any[];
}

export type RpcServiceMap = Record<string, (...args: any[]) => any>;

/**
 * Strict Action Registry & Access Control Matrix (Allowlist).
 * Every callable RPC action MUST be explicitly registered here with its minimum role
 * and ownership boundaries.
 */
export function buildActionPolicies(services: RpcServiceMap): Record<string, ActionPolicy> {
  return {
    // ── Public / Anonymous Safe Queries ──
    getSystemSettings: { role: "public" },
    getSettingByKey: {
      role: "public",
      ownership: (user, args) => {
        const requestedKey = typeof args[0] === "string" ? args[0] : "";
        const PUBLIC_ALLOWED_SETTING_KEYS = new Set([
          "academic_year_completion",
          "system_status",
          "branding",
          "departments",
        ]);
        const STUDENT_ALLOWED_SETTING_KEYS = new Set([
          "academic_year_completion",
          "system_status",
          "branding",
          "departments",
          "custom_groups",
          "deleted_default_documents",
          "hide_drive_company_identity",
        ]);

        if (isPrivilegedStaffRole(user.role)) {
          return true;
        }
        if (user.role === "student") {
          return STUDENT_ALLOWED_SETTING_KEYS.has(requestedKey);
        }
        return PUBLIC_ALLOWED_SETTING_KEYS.has(requestedKey);
      },
    },

    // ── Admin-Only Directory & System Actions ──
    getStudents: { role: "staff" },
    matchStudentsByJd: { role: "staff" },

    // ── Authenticated / Student-Safe Actions ──
    getDrives: {
      role: "authenticated",
      sanitizeArgs: (user, args) => {
        if (user.role === "student") {
          const opts = args[0] && typeof args[0] === "object" ? (args[0] as Record<string, unknown>) : {};
          return [{ ...opts, maskCompanyForStudent: true }];
        }
        return args;
      },
    },
    getCompanies: { role: "authenticated" },
    getDistinctBatches: { role: "authenticated" },
    getDistinctDepartments: { role: "authenticated" },
    getTemplates: { role: "authenticated" },
    getNotices: { role: "authenticated" },
    getNoticesAll: { role: "authenticated" },
    getEvents: { role: "authenticated" },
    getEventsAll: { role: "authenticated" },
    getNoticeRsvps: { role: "staff" },
    getLeaderboardData: {
      role: "authenticated",
      sanitizeArgs: (user, args) => {
        const raw =
          args[0] && typeof args[0] === "object"
            ? (args[0] as Record<string, unknown>)
            : {};
        const safeOpts = {
          limit: typeof raw.limit === "number" ? raw.limit : undefined,
          offset: typeof raw.offset === "number" ? raw.offset : undefined,
          department: typeof raw.department === "string" ? raw.department : undefined,
          year: typeof raw.year === "number" ? raw.year : undefined,
        };
        if (!isPrivilegedStaffRole(user.role)) {
          return [{ ...safeOpts, viewerRole: "student", viewerStudentId: user.studentId }];
        }
        return [safeOpts];
      },
    },
    getRecentActivity: { role: "staff" },
    logAudit: {
      role: "staff",
      sanitizeArgs: (user, args) => {
        const raw = args[0] && typeof args[0] === "object" && !Array.isArray(args[0])
          ? (args[0] as Record<string, unknown>)
          : {};
        const sanitizedPayload: Record<string, unknown> = {
          action: raw.action,
          entity_type: raw.entity_type ?? raw.resource,
          entity_id: raw.entity_id ?? raw.resource_id,
          new_data_json: raw.new_data_json ?? raw.details,
        };
        return [sanitizedPayload, user.id];
      },
    },
    validatePlacementFormResponses: { role: "authenticated" },
    evaluateStudentEligibility: { role: "authenticated" },

    // ── Student-Scoped Operations with Strict Ownership ──
    applyToDrive: {
      role: "student",
      ownership: (user, args) => {
        if (user.role !== "student" || !user.studentId) return false;
        if (args[0] && args[0] !== user.studentId) return false;
        return true;
      },
      sanitizeArgs: (user, args) => [user.studentId, args[1]],
    },
    applyToDriveWithForm: {
      role: "student",
      ownership: (user, args) => {
        if (user.role !== "student" || !user.studentId) return false;
        const payload = args[0] && typeof args[0] === "object" ? (args[0] as Record<string, unknown>) : {};
        if (payload.studentId && payload.studentId !== user.studentId) return false;
        return true;
      },
      sanitizeArgs: (user, args) => {
        const payload = args[0] && typeof args[0] === "object" ? { ...(args[0] as Record<string, unknown>) } : {};
        payload.studentId = user.studentId;
        return [payload];
      },
    },
    getStudentAppliedDriveIds: {
      role: "authenticated",
      ownership: (user, args) => isPrivilegedStaffRole(user.role) || args[0] === user.studentId,
    },
    getStudentApplications: {
      role: "authenticated",
      ownership: (user, args) => isPrivilegedStaffRole(user.role) || args[0] === user.studentId,
    },
    getStudentOffers: {
      role: "authenticated",
      ownership: (user, args) => isPrivilegedStaffRole(user.role) || args[0] === user.studentId,
    },
    getStudentApplicationStats: {
      role: "authenticated",
      ownership: (user, args) => isPrivilegedStaffRole(user.role) || args[0] === user.studentId,
    },
    acceptOffer: {
      role: "authenticated",
      ownership: (user, args) => {
        if (isPrivilegedStaffRole(user.role)) return true;
        if (user.role !== "student" || !user.studentId) return false;
        return !args[0] || args[0] === user.studentId;
      },
      sanitizeArgs: (user, args) => {
        if (isPrivilegedStaffRole(user.role)) {
          return [args[0], args[1], user.role, user.id];
        }
        return [user.studentId, args[1], "student", user.id];
      },
    },
    setOfferJoiningDate: {
      role: "authenticated",
      ownership: (user, args) =>
        isPrivilegedStaffRole(user.role) || (user.role === "student" && Boolean(user.studentId) && args[0] === user.studentId),
      sanitizeArgs: (user, args) => {
        if (isPrivilegedStaffRole(user.role)) return args;
        return [user.studentId, args[1], args[2], args[3], args[4], args[5]];
      },
    },
    getStudentProfile: {
      role: "authenticated",
      ownership: (user, args) => isPrivilegedStaffRole(user.role) || args[0] === user.studentId,
    },
    updateStudentProfile: {
      role: "authenticated",
      ownership: (user, args) =>
        isPrivilegedStaffRole(user.role) ||
        (user.role === "student" && Boolean(user.studentId) && args[0] === user.studentId),
      sanitizeArgs: (user, args) => {
        if (!isPrivilegedStaffRole(user.role)) {
          return [
            user.studentId,
            sanitizeStudentProfilePayload(args[1]),
            { isPrivilegedStaff: false },
          ];
        }
        return [args[0], args[1], { isPrivilegedStaff: true }];
      },
    },
    uploadAvatar: {
      role: "authenticated",
      ownership: (user, args) => isPrivilegedStaffRole(user.role) || args[0] === user.id,
    },
    updateProfilePicture: {
      role: "authenticated",
      ownership: (user, args) => isPrivilegedStaffRole(user.role) || args[0] === user.id,
    },
    getStudentDashboardStats: {
      role: "authenticated",
      ownership: (user, args) => isPrivilegedStaffRole(user.role) || args[0] === user.studentId,
    },
    getStudentActivity: {
      role: "authenticated",
      ownership: (user, args) => isPrivilegedStaffRole(user.role) || args[0] === user.studentId,
    },
    generateStudentProfilePDF: {
      role: "authenticated",
      ownership: (user, args) => isPrivilegedStaffRole(user.role) || args[0] === user.studentId,
    },
    generateStudentReport: {
      role: "authenticated",
      ownership: (user, args) => isPrivilegedStaffRole(user.role) || args[0] === user.studentId,
    },
    getStudentProjects: {
      role: "authenticated",
      ownership: (user, args) => isPrivilegedStaffRole(user.role) || args[0] === user.studentId,
    },
    createStudentProject: {
      role: "authenticated",
      ownership: (user, args) => {
        if (isPrivilegedStaffRole(user.role)) return true;
        if (user.role === "student" && user.studentId) {
          if (!args[0]) args[0] = {};
          args[0].student_id = user.studentId;
          return true;
        }
        return false;
      },
    },
    updateStudentProject: {
      role: "authenticated",
      ownership: async (user, args) => {
        if (isPrivilegedStaffRole(user.role)) return true;
        const projectId = args[0];
        if (!projectId || !user.studentId) return false;
        const projects = await services.getStudentProjects(user.studentId);
        return Array.isArray(projects) && projects.some((p: any) => p.id === projectId);
      },
    },
    deleteStudentProject: {
      role: "authenticated",
      ownership: async (user, args) => {
        if (isPrivilegedStaffRole(user.role)) return true;
        const projectId = args[0];
        if (!projectId || !user.studentId) return false;
        const projects = await services.getStudentProjects(user.studentId);
        return Array.isArray(projects) && projects.some((p: any) => p.id === projectId);
      },
    },
    getStudentDocuments: {
      role: "authenticated",
      ownership: (user, args) => isPrivilegedStaffRole(user.role) || args[0] === user.studentId,
    },
    getStudentDocumentsOverview: {
      role: "authenticated",
      ownership: (user, args) => isPrivilegedStaffRole(user.role) || args[0] === user.studentId,
    },
    seedStudentDefaultDocuments: {
      role: "authenticated",
      ownership: (user, args) => isPrivilegedStaffRole(user.role) || args[0] === user.studentId,
    },
    createStudentDocumentEntry: {
      role: "authenticated",
      ownership: (user, args) => {
        if (user.role === "student" && user.studentId) {
          if (!args[0]) args[0] = {};
          args[0].studentId = user.studentId;
        }
        return isPrivilegedStaffRole(user.role) || (user.role === "student" && Boolean(user.studentId));
      },
    },
    updateStudentDocumentEntry: {
      role: "authenticated",
      ownership: async (user, args) => {
        if (isPrivilegedStaffRole(user.role)) return true;
        if (user.role !== "student" || !user.studentId) return false;
        const payload = args[0] || {};
        if (!payload.isVirtual && payload.docId) {
          const docs = await services.getStudentDocuments(user.studentId);
          if (!Array.isArray(docs) || !docs.some((d: any) => d.id === payload.docId)) {
            return false;
          }
        }
        payload.studentId = user.studentId;
        return true;
      },
    },
    upsertStudentDocument: {
      role: "authenticated",
      ownership: async (user, args) => {
        if (isPrivilegedStaffRole(user.role)) return true;
        if (user.role !== "student" || !user.studentId) return false;
        const docPayload = (args[0] || {}) as Record<string, unknown>;
        if (docPayload.id) {
          const existingDocs = await services.getStudentDocuments(user.studentId);
          if (!Array.isArray(existingDocs) || !existingDocs.some((d: any) => d.id === docPayload.id)) {
            return false;
          }
        }
        return true;
      },
      sanitizeArgs: (user, args) => {
        let raw: Record<string, unknown> = {};
        if (args[0] && typeof args[0] === "object" && !Array.isArray(args[0])) {
          raw = args[0] as Record<string, unknown>;
        } else if (typeof args[0] === "string" && typeof args[2] === "string") {
          // Support legacy 6-element positional tuple [studentId, documentType, title, url, verificationStatus?, metadata?]
          const extra = args[5] && typeof args[5] === "object" && !Array.isArray(args[5])
            ? (args[5] as Record<string, unknown>)
            : {};
          raw = {
            ...extra,
            student_id: args[0],
            document_type: args[1],
            title: args[2],
            url: args[3],
          };
        }
        if (!isPrivilegedStaffRole(user.role)) {
          const safe = stripDocumentVerificationMetadata(raw);
          safe.student_id = user.studentId;
          delete safe.studentId;
          return [safe, { allowVerificationStatus: false }];
        }
        return [raw, { allowVerificationStatus: true }];
      },
    },
    deleteStudentDocument: {
      role: "authenticated",
      ownership: async (user, args) => {
        if (isPrivilegedStaffRole(user.role)) return true;
        const docId = args[0];
        if (!docId || !user.studentId) return false;
        const docs = await services.getStudentDocuments(user.studentId);
        return Array.isArray(docs) && docs.some((d: any) => d.id === docId);
      },
    },

    // ── System Admin Only Operations ──
    enqueueJob: { role: "admin" },
    updateSystemSettings: { role: "admin" },
    updateSettingByKey: { role: "admin" },
    getInfrastructureMetrics: { role: "admin" },

    // ── Staff & Admin Placement Operations ──
    getAllStudents: { role: "staff" },
    createStudent: { role: "staff" },
    deleteStudent: { role: "admin" },
    syncStudentRow: { role: "staff" },
    updateStudentVerification: { role: "staff" },
    flagStudent: { role: "staff" },
    bulkCreateStudents: { role: "staff" },
    bulkUploadResults: { role: "staff" },
    getFilteredStudentCount: { role: "staff" },

    createDrive: { role: "staff" },
    updateDrive: { role: "staff" },
    deleteDrive: { role: "admin" },
    updateDriveStages: { role: "staff" },
    updateAllDriveStages: { role: "admin" },
    createCompany: { role: "staff" },
    updateCompany: { role: "staff" },
    deleteCompany: { role: "admin" },
    createTemplate: { role: "staff" },
    updateTemplate: { role: "staff" },
    deleteTemplate: { role: "staff" },

    getApplications: { role: "staff" },
    updateApplicationStage: { role: "staff" },
    bulkUpdateApplicationStage: { role: "staff" },
    resetApplicationsStage: { role: "staff" },
    transitionApplication: { role: "staff" },
    bulkTransitionApplications: { role: "staff" },
    recalculateStudentPlacementStatus: { role: "staff" },
    safeRemoveDriveStage: { role: "staff" },
    updateApplicationCtc: { role: "staff" },
    getOffers: { role: "staff" },
    deleteOffer: { role: "admin" },
    updateOffer: { role: "staff" },
    updateOfferStatus: { role: "staff" },
    updateOfferVerification: { role: "staff" },
    bulkCreateOffers: { role: "staff" },

    createNotice: { role: "staff" },
    updateNotice: { role: "staff" },
    deleteNotice: { role: "staff" },
    toggleNoticePin: { role: "staff" },
    createEvent: { role: "staff" },
    updateEvent: { role: "staff" },
    deleteEvent: { role: "staff" },

    getDashboardStats: { role: "staff" },
    getApplicationStats: { role: "staff" },
    getReportStats: { role: "staff" },
    getTrendData: { role: "staff" },
    getDepartmentAnalytics: { role: "staff" },
    getCompanyAnalytics: { role: "staff" },
    getYearAnalytics: { role: "staff" },
    getCrossAnalytics: { role: "staff" },
    generateSystemReport: { role: "staff" },
    getPendingApprovals: { role: "staff" },
    getAdminTasks: { role: "staff" },

    getAllStudentDocuments: { role: "staff" },
    updateStudentDocumentVerification: { role: "staff" },
    getAdminDocumentsOverview: { role: "staff" },
    adminDeleteDocumentGroup: { role: "staff" },
    adminBroadcastDocumentRequest: { role: "staff" },
    adminUpdateDocumentRequest: { role: "staff" },

    generateDriveEligibilityShortlist: { role: "staff" },
    autoShortlistDriveApplicants: { role: "staff" },
    scanAndQueueDeadlineReminders: { role: "staff" },
    reviewStudentDocument: { role: "staff" },
    reviewOfferApproval: { role: "staff" },
    reviewDriveApproval: { role: "staff" },

    // Compliance & Student Data Lifecycle
    getMyConsentStatus: {
      role: "authenticated",
      sanitizeArgs: (user) => [user.id],
    },
    recordMyConsent: {
      role: "authenticated",
      sanitizeArgs: (user, args) => {
        const payload = (args[0] && typeof args[0] === "object" ? args[0] : {}) as Record<string, unknown>;
        return [
          {
            userId: user.id,
            policyType: payload.policyType,
            granted: payload.granted,
          },
        ];
      },
    },
    exportMyPersonalData: {
      role: "authenticated",
      sanitizeArgs: (user) => [user.id, user.studentId],
    },
    submitMyErasureRequest: {
      role: "authenticated",
      sanitizeArgs: (user, args) => {
        const payload = (args[0] && typeof args[0] === "object" ? args[0] : {}) as Record<string, unknown>;
        return [
          {
            userId: user.id,
            studentId: user.studentId,
            reason: payload.reason,
            scope: payload.scope,
          },
        ];
      },
    },
    getMyErasureRequests: {
      role: "public",
      ownership: (user) => Boolean(user.id && user.id !== "anonymous"),
      sanitizeArgs: (user) => [user.id],
    },
    getAdminErasureRequests: { role: "staff" },
    reviewErasureRequest: {
      role: "staff",
      sanitizeArgs: (user, args) => {
        const payload = (args[0] && typeof args[0] === "object" ? args[0] : {}) as Record<string, unknown>;
        return [
          {
            requestId: payload.requestId,
            reviewerUserId: user.id,
            nextStatus: payload.nextStatus,
            reviewNotes: payload.reviewNotes,
          },
        ];
      },
    },
    retryErasureExternalOperations: {
      role: "staff",
      sanitizeArgs: (user, args) => {
        const payload = (args[0] && typeof args[0] === "object" ? args[0] : {}) as Record<string, unknown>;
        return [
          {
            requestId: payload.requestId,
            reviewerUserId: user.id,
          },
        ];
      },
    },
    resolveErasureExternalOperation: {
      role: "staff",
      sanitizeArgs: (user, args) => {
        const payload = (args[0] && typeof args[0] === "object" ? args[0] : {}) as Record<string, unknown>;
        return [
          {
            operationId: payload.operationId,
            reviewerUserId: user.id,
            resolutionNotes: payload.resolutionNotes,
          },
        ];
      },
    },
  };
}

export function checkPolicyRole(policyRole: RoleRequirement, userRole: AuthenticatedUser["role"]): boolean {
  if (policyRole === "public") return true;
  if (policyRole === "authenticated") return userRole !== "guest";
  if (policyRole === "admin") return userRole === "admin";
  if (policyRole === "staff") return isPrivilegedStaffRole(userRole);
  if (policyRole === "student") return userRole === "student" || isPrivilegedStaffRole(userRole);
  return false;
}
