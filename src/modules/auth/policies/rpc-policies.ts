import "server-only";
import { isPrivilegedStaffRole, type AuthenticatedUser } from "../types";

export const BOT_PROTECTED_ACTIONS: Record<string, string> = {
  applyToDrive: "job_apply",
  applyToDriveWithForm: "job_apply",
  createStudent: "student_create",
};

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

    // ── Authenticated / Student-Safe Actions ──
    getDrives: { role: "authenticated" },
    getCompanies: { role: "authenticated" },
    getDistinctBatches: { role: "authenticated" },
    getDistinctDepartments: { role: "authenticated" },
    getTemplates: { role: "authenticated" },
    getNotices: { role: "authenticated" },
    getNoticesAll: { role: "authenticated" },
    getEvents: { role: "authenticated" },
    getEventsAll: { role: "authenticated" },
    getNoticeRsvps: { role: "authenticated" },
    getLeaderboardData: { role: "authenticated" },
    getRecentActivity: { role: "authenticated" },
    logAudit: { role: "authenticated" },
    validatePlacementFormResponses: { role: "authenticated" },
    evaluateStudentEligibility: { role: "authenticated" },

    // ── Student-Scoped Operations with Strict Ownership ──
    applyToDrive: {
      role: "authenticated",
      ownership: (user, args) => {
        if (user.role === "student" && user.studentId) {
          args[0] = user.studentId;
        }
        return isPrivilegedStaffRole(user.role) || (user.role === "student" && Boolean(user.studentId));
      },
    },
    applyToDriveWithForm: {
      role: "authenticated",
      ownership: (user, args) => {
        if (user.role === "student" && user.studentId) {
          if (!args[0]) args[0] = {};
          args[0].studentId = user.studentId;
        }
        return isPrivilegedStaffRole(user.role) || (user.role === "student" && Boolean(user.studentId));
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
      ownership: (user, args) => isPrivilegedStaffRole(user.role) || args[0] === user.studentId,
    },
    setOfferJoiningDate: {
      role: "authenticated",
      ownership: (user, args) => isPrivilegedStaffRole(user.role) || args[0] === user.studentId,
    },
    getStudentProfile: {
      role: "authenticated",
      ownership: (user, args) => isPrivilegedStaffRole(user.role) || args[0] === user.studentId,
    },
    updateStudentProfile: {
      role: "authenticated",
      ownership: (user, args) => isPrivilegedStaffRole(user.role) || args[0] === user.studentId,
      sanitizeArgs: (user, args) => {
        if (!isPrivilegedStaffRole(user.role)) {
          const payload = (args[1] || {}) as Record<string, unknown>;
          const sanitized: Record<string, unknown> = { ...payload };
          const FORBIDDEN_STUDENT_FIELDS = [
            "cgpa",
            "active_arrears",
            "history_of_arrears",
            "history_of_backlogs",
            "tenth_score",
            "twelfth_score",
            "diploma_score",
            "semester_cgpa",
            "department",
            "year",
            "register_number",
            "placement_status",
            "verification_status",
          ];
          FORBIDDEN_STUDENT_FIELDS.forEach((f) => delete sanitized[f]);
          args[1] = sanitized;
        }
        return args;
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
        if (user.role === "student" && user.studentId) {
          if (!args[0]) args[0] = {};
          args[0].student_id = user.studentId;
        }
        return true;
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
        if (!args[0]) args[0] = {};
        const docPayload = args[0];
        if (docPayload.id) {
          const existingDocs = await services.getStudentDocuments(user.studentId);
          if (Array.isArray(existingDocs) && !existingDocs.some((d: any) => d.id === docPayload.id)) {
            return false;
          }
        }
        docPayload.student_id = user.studentId;
        return true;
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
  };
}

export function checkPolicyRole(policyRole: RoleRequirement, userRole: AuthenticatedUser["role"]): boolean {
  if (policyRole === "public" || policyRole === "authenticated") return true;
  if (policyRole === "admin") return userRole === "admin";
  if (policyRole === "staff") return isPrivilegedStaffRole(userRole);
  if (policyRole === "student") return userRole === "student" || isPrivilegedStaffRole(userRole);
  return false;
}
