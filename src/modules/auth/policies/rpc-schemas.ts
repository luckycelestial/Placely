import "server-only";
import { z } from "zod";

const uuidStr = z.string().uuid("Invalid UUID identifier.");
const nonEmptyStr = z.string().trim().min(1, "Required string cannot be empty.");
const boundedStr = (max = 500) => z.string().trim().max(max);
const optionalNullableStr = (max = 1000) => z.string().trim().max(max).nullable().optional();
const requiredSafeUrl = z
  .string()
  .trim()
  .min(1, "Required URL cannot be empty.")
  .max(2048)
  .refine(
    (val) => {
      if (val.startsWith("/")) return true;
      try {
        const parsed = new URL(val);
        return parsed.protocol === "http:" || parsed.protocol === "https:";
      } catch {
        return false;
      }
    },
    { message: "URL must be a relative path or http/https URL." }
  );
const optionalSafeUrl = z
  .string()
  .trim()
  .max(2048)
  .refine(
    (val) => {
      if (!val) return true;
      if (val.startsWith("/")) return true;
      try {
        const parsed = new URL(val);
        return parsed.protocol === "http:" || parsed.protocol === "https:";
      } catch {
        return false;
      }
    },
    { message: "URL must be a relative path or http/https URL." }
  )
  .nullable()
  .optional();

const dateStr = z
  .string()
  .trim()
  .refine((val) => !Number.isNaN(Date.parse(val)), { message: "Invalid date/time string." });

const paginationObjectSchema = z
  .object({
    page: z.coerce.number().int().min(1).max(10_000).optional(),
    pageSize: z.coerce.number().int().min(1).max(200).optional(),
    limit: z.coerce.number().int().min(1).max(200).optional(),
    offset: z.coerce.number().int().min(0).max(100_000).optional(),
    search: boundedStr(200).optional(),
    department: boundedStr(100).optional(),
    dept: z.union([boundedStr(200), z.array(boundedStr(100)).max(25)]).optional(),
    batch: z.coerce.number().int().min(2000).max(2100).optional(),
    year: z.coerce.number().int().min(2000).max(2100).optional(),
    status: boundedStr(64).optional(),
    minCgpa: z.coerce.number().min(0).max(10).optional(),
    maxCgpa: z.coerce.number().min(0).max(10).optional(),
    minLeetcode: z.coerce.number().int().min(0).max(10_000).optional(),
    specialization: z.union([boundedStr(200), z.array(boundedStr(100)).max(25)]).optional(),
    specializationMode: z.enum(["any", "all"]).optional(),
    company: boundedStr(200).optional(),
    interest: z.union([boundedStr(200), z.array(boundedStr(100)).max(25)]).optional(),
    interestMode: z.enum(["any", "all"]).optional(),
    lightweight: z.boolean().optional(),
  })
  .strict();

const studentInputSchema = z
  .object({
    name: nonEmptyStr.max(200),
    regNo: nonEmptyStr.max(64),
    dept: nonEmptyStr.max(100),
    year: z.coerce.number().int().min(2000).max(2100).optional(),
    cgpa: z.coerce.number().min(0).max(10).nullable().optional(),
    email: z.string().trim().email().max(255).nullable().optional(),
    phone: optionalNullableStr(32),
  })
  .passthrough();

const driveInputSchema = z
  .object({
    companyId: uuidStr.optional(),
    company_id: uuidStr.optional(),
    roleTitle: nonEmptyStr.max(200).optional(),
    role_title: nonEmptyStr.max(200).optional(),
    driveType: boundedStr(64).optional(),
    drive_type: boundedStr(64).optional(),
    status: boundedStr(64).optional(),
    minCgpa: z.coerce.number().min(0).max(10).nullable().optional(),
    min_cgpa: z.coerce.number().min(0).max(10).nullable().optional(),
    maxBacklogs: z.coerce.number().int().min(0).max(50).nullable().optional(),
    max_backlogs: z.coerce.number().int().min(0).max(50).nullable().optional(),
    applicationStart: dateStr.nullable().optional(),
    application_start: dateStr.nullable().optional(),
    applicationEnd: dateStr.nullable().optional(),
    application_end: dateStr.nullable().optional(),
  })
  .passthrough();

const companyInputSchema = z
  .object({
    name: nonEmptyStr.max(200),
    website: optionalSafeUrl,
    industry: optionalNullableStr(120),
    location: optionalNullableStr(200),
    description: optionalNullableStr(5000),
  })
  .passthrough();

const noticeInputSchema = z
  .object({
    title: nonEmptyStr.max(250),
    content: nonEmptyStr.max(10_000),
    category: boundedStr(64).optional(),
    isPinned: z.boolean().optional(),
    is_pinned: z.boolean().optional(),
  })
  .passthrough();

const eventInputSchema = z
  .object({
    title: nonEmptyStr.max(250),
    description: optionalNullableStr(5000),
    location: optionalNullableStr(250),
    startAt: dateStr.optional(),
    start_at: dateStr.optional(),
    endAt: dateStr.nullable().optional(),
    end_at: dateStr.nullable().optional(),
  })
  .passthrough();

const projectPayloadSchema = z
  .object({
    studentId: uuidStr.optional(),
    student_id: uuidStr.optional(),
    title: nonEmptyStr.max(200),
    domain: optionalNullableStr(120),
    description: optionalNullableStr(5000),
    techStack: z.union([z.array(boundedStr(64)).max(30), boundedStr(500)]).nullable().optional(),
    projectUrl: optionalSafeUrl,
    githubUrl: optionalSafeUrl,
  })
  .passthrough();

const noArgsSchema = z.tuple([]);

/**
 * Validates the outer JSON envelope of every POST /api/rpc request.
 */
export const rpcRequestEnvelopeSchema = z.object({
  action: z
    .string({ error: "Action name is required." })
    .trim()
    .min(1, "Action name is required.")
    .max(100, "Action name is too long."),
  args: z.array(z.unknown()).max(25, "Too many arguments.").optional().default([]),
  turnstileToken: z.string().max(4096).optional(),
});

/**
 * Per-action Zod argument validators (tuple of positional args).
 */
export const RPC_ARG_SCHEMAS: Record<string, z.ZodType<unknown[]>> = {
  // Public & Shared Reads
  getSystemSettings: noArgsSchema,
  getSettingByKey: z.tuple([nonEmptyStr.max(120), z.unknown().optional()]),
  getStudents: z.tuple([paginationObjectSchema.optional()]),
  matchStudentsByJd: z.tuple([
    z
      .object({
        jdText: z.string().max(15_000).optional(),
        skills: z.array(nonEmptyStr.max(60)).max(50).optional(),
        minCgpa: z.coerce.number().min(0).max(10).optional(),
        maxArrears: z.coerce.number().int().min(0).max(50).optional(),
        dept: z.string().max(200).optional(),
        status: z.string().max(50).optional(),
        minMatchPercent: z.coerce.number().min(0).max(100).optional(),
      })
      .strict(),
  ]),
  getDrives: z.tuple([z.record(z.string(), z.unknown()).optional()]),
  getCompanies: noArgsSchema,
  getDistinctBatches: noArgsSchema,
  getDistinctDepartments: noArgsSchema,
  getTemplates: noArgsSchema,
  getNotices: z.tuple([z.coerce.number().int().min(1).max(200).optional()]),
  getNoticesAll: noArgsSchema,
  getEvents: noArgsSchema,
  getEventsAll: noArgsSchema,
  getNoticeRsvps: z.tuple([nonEmptyStr.max(120)]),
  getLeaderboardData: z.tuple([
    z
      .object({
        limit: z.coerce.number().int().min(1).max(500).optional(),
        offset: z.coerce.number().int().min(0).max(10_000).optional(),
        department: boundedStr(100).optional(),
        year: z.coerce.number().int().min(2000).max(2100).optional(),
      })
      .strict()
      .optional(),
  ]),
  getRecentActivity: noArgsSchema,
  logAudit: z.tuple([
    z
      .object({
        action: nonEmptyStr.max(120),
        entityType: nonEmptyStr.max(120).optional(),
        entity_type: nonEmptyStr.max(120).optional(),
        entityId: boundedStr(120).optional(),
        entity_id: boundedStr(120).optional(),
        oldDataJson: z.unknown().optional(),
        newDataJson: z.unknown().optional(),
      })
      .passthrough(),
  ]),

  // Eligibility & Form Validation
  validatePlacementFormResponses: z.tuple([
    z.array(z.record(z.string(), z.unknown())).max(100),
    z.record(z.string(), z.unknown()),
  ]),
  evaluateStudentEligibility: z.tuple([
    z.record(z.string(), z.unknown()),
    z.record(z.string(), z.unknown()),
  ]),

  // Student-Scoped Application & Offer Operations
  applyToDrive: z.tuple([uuidStr, uuidStr]),
  applyToDriveWithForm: z.tuple([
    z
      .object({
        studentId: uuidStr,
        driveId: uuidStr,
        formResponses: z.record(z.string(), z.unknown()).optional(),
      })
      .passthrough(),
  ]),
  getStudentAppliedDriveIds: z.tuple([uuidStr]),
  getStudentApplications: z.tuple([uuidStr]),
  getStudentOffers: z.tuple([uuidStr]),
  getStudentApplicationStats: z.tuple([uuidStr]),
  acceptOffer: z.tuple([uuidStr, uuidStr]),
  setOfferJoiningDate: z.tuple([
    uuidStr,
    uuidStr,
    uuidStr,
    nonEmptyStr.max(200),
    z.union([z.string().max(64), z.number().min(0).max(10_000)]),
    nonEmptyStr.max(64),
  ]),

  // Student-Scoped Profile, Activity & Documents
  getStudentProfile: z.tuple([uuidStr]),
  updateStudentProfile: z.tuple([uuidStr, z.record(z.string(), z.unknown())]),
  uploadAvatar: z.tuple([uuidStr, optionalSafeUrl, z.string().max(120).optional()]),
  updateProfilePicture: z.tuple([uuidStr, optionalSafeUrl]),
  getStudentDashboardStats: z.tuple([uuidStr]),
  getStudentActivity: z.tuple([uuidStr]),
  generateStudentProfilePDF: z.tuple([uuidStr]),
  generateStudentReport: z.tuple([uuidStr]),
  getStudentProjects: z.tuple([uuidStr]),
  createStudentProject: z.tuple([projectPayloadSchema]),
  updateStudentProject: z.tuple([uuidStr, projectPayloadSchema.partial()]),
  deleteStudentProject: z.tuple([uuidStr]),
  getStudentDocuments: z.tuple([uuidStr]),
  getStudentDocumentsOverview: z.tuple([uuidStr]),
  seedStudentDefaultDocuments: z.tuple([
    uuidStr,
    z
      .array(
        z
          .object({
            title: nonEmptyStr.max(200),
            document_type: nonEmptyStr.max(100),
            url: boundedStr(2048),
            storage_path: boundedStr(500).optional(),
            is_required: z.boolean().optional(),
          })
          .strict()
      )
      .max(25)
      .optional(),
  ]),
  createStudentDocumentEntry: z.tuple([
    z
      .object({
        studentId: uuidStr,
        documentType: nonEmptyStr.max(100),
        title: nonEmptyStr.max(200),
        url: requiredSafeUrl,
      })
      .passthrough(),
  ]),
  updateStudentDocumentEntry: z.tuple([
    z
      .object({
        docId: z
          .union([uuidStr, z.string().trim().regex(/^req-[a-zA-Z0-9_-]{1,120}$/)])
          .optional(),
        id: z
          .union([uuidStr, z.string().trim().regex(/^req-[a-zA-Z0-9_-]{1,120}$/)])
          .optional(),
        title: boundedStr(200).optional(),
        url: optionalSafeUrl,
      })
      .refine((v) => Boolean(v.docId || v.id), { message: "docId is required." })
      .passthrough(),
  ]),
  upsertStudentDocument: z.union([
    z.tuple([
      z
        .object({
          title: nonEmptyStr.max(200),
          url: requiredSafeUrl,
        })
        .passthrough(),
    ]),
    z.tuple([
      uuidStr,
      nonEmptyStr.max(100),
      nonEmptyStr.max(200),
      requiredSafeUrl,
      z.string().max(64).optional(),
      z.record(z.string(), z.unknown()).optional(),
    ]),
  ]),
  deleteStudentDocument: z.tuple([uuidStr]),

  // Admin & System Operations
  enqueueJob: z.tuple([nonEmptyStr.max(100), z.record(z.string(), z.unknown())]).rest(z.unknown()),
  updateSystemSettings: z.tuple([z.record(z.string(), z.unknown())]),
  updateSettingByKey: z.tuple([nonEmptyStr.max(120), z.unknown()]),
  getInfrastructureMetrics: noArgsSchema,

  // Staff Student Management
  getAllStudents: z.tuple([paginationObjectSchema.optional()]),
  createStudent: z.tuple([studentInputSchema]),
  deleteStudent: z.tuple([uuidStr]),
  syncStudentRow: z.tuple([z.record(z.string(), z.unknown())]),
  updateStudentVerification: z.tuple([uuidStr, z.enum(["pending", "verified", "rejected"])]),
  flagStudent: z.tuple([uuidStr, z.boolean(), boundedStr(500).optional()]),
  bulkCreateStudents: z.tuple([z.array(studentInputSchema).min(1).max(500)]),
  bulkUploadResults: z.tuple([z.array(z.record(z.string(), z.unknown())).min(1).max(1000)]),
  getFilteredStudentCount: z.tuple([paginationObjectSchema.optional()]),

  // Placement Drives, Companies & Templates
  createDrive: z.tuple([driveInputSchema]),
  updateDrive: z.tuple([uuidStr, driveInputSchema.partial()]),
  deleteDrive: z.tuple([uuidStr]),
  updateDriveStages: z.tuple([uuidStr, z.array(z.record(z.string(), z.unknown())).max(30)]),
  updateAllDriveStages: z.tuple([z.array(z.record(z.string(), z.unknown())).max(30)]),
  createCompany: z.tuple([companyInputSchema]),
  updateCompany: z.tuple([uuidStr, companyInputSchema.partial()]),
  deleteCompany: z.tuple([uuidStr]),
  createTemplate: z.tuple([z.record(z.string(), z.unknown())]),
  updateTemplate: z.tuple([uuidStr, z.record(z.string(), z.unknown())]),
  deleteTemplate: z.tuple([uuidStr]),

  // Applications & State Engine
  getApplications: z.tuple([z.record(z.string(), z.unknown()).optional()]),
  updateApplicationStage: z.tuple([uuidStr, nonEmptyStr.max(100), z.unknown().optional()]),
  bulkUpdateApplicationStage: z.tuple([z.array(uuidStr).min(1).max(500), nonEmptyStr.max(100)]),
  resetApplicationsStage: z.tuple([uuidStr, nonEmptyStr.max(100).optional()]),
  transitionApplication: z.tuple([
    z
      .object({
        applicationId: uuidStr,
        targetStageId: nonEmptyStr.max(100),
        expectedCurrentStage: boundedStr(100).optional(),
      })
      .passthrough(),
  ]),
  bulkTransitionApplications: z.tuple([
    z
      .object({
        applicationIds: z.array(uuidStr).min(1).max(500),
        targetStageId: nonEmptyStr.max(100),
      })
      .passthrough(),
  ]),
  recalculateStudentPlacementStatus: z.tuple([uuidStr]),
  safeRemoveDriveStage: z.tuple([uuidStr, nonEmptyStr.max(100)]),
  updateApplicationCtc: z.tuple([uuidStr, z.coerce.number().min(0).max(10_000)]),

  // Offers
  getOffers: z.tuple([z.record(z.string(), z.unknown()).optional()]),
  deleteOffer: z.tuple([uuidStr]),
  updateOffer: z.tuple([uuidStr, z.record(z.string(), z.unknown())]),
  updateOfferStatus: z.tuple([uuidStr, nonEmptyStr.max(64)]),
  updateOfferVerification: z.tuple([uuidStr, z.enum(["pending", "verified", "rejected"])]),
  bulkCreateOffers: z.tuple([z.array(z.record(z.string(), z.unknown())).min(1).max(500)]),

  // Notices & Events
  createNotice: z.tuple([noticeInputSchema]),
  updateNotice: z.tuple([uuidStr, noticeInputSchema.partial()]),
  deleteNotice: z.tuple([uuidStr]),
  toggleNoticePin: z.tuple([uuidStr, z.boolean()]),
  createEvent: z.tuple([eventInputSchema]),
  updateEvent: z.tuple([uuidStr, eventInputSchema.partial()]),
  deleteEvent: z.tuple([uuidStr]),

  // Analytics & Reports
  getDashboardStats: noArgsSchema,
  getApplicationStats: z.tuple([boundedStr(100).optional()]),
  getReportStats: noArgsSchema,
  getTrendData: noArgsSchema,
  getDepartmentAnalytics: noArgsSchema,
  getCompanyAnalytics: noArgsSchema,
  getYearAnalytics: noArgsSchema,
  getCrossAnalytics: noArgsSchema,
  generateSystemReport: z.tuple([z.record(z.string(), z.unknown()).optional()]),
  getPendingApprovals: noArgsSchema,
  getAdminTasks: noArgsSchema,

  // Admin Documents & Workflows
  getAllStudentDocuments: noArgsSchema,
  updateStudentDocumentVerification: z.tuple([
    uuidStr,
    z.enum(["pending", "verified", "rejected"]),
    optionalNullableStr(500),
  ]),
  getAdminDocumentsOverview: noArgsSchema,
  adminDeleteDocumentGroup: z.tuple([nonEmptyStr.max(200)]),
  adminBroadcastDocumentRequest: z.tuple([z.record(z.string(), z.unknown())]),
  adminUpdateDocumentRequest: z.tuple([
    z
      .object({
        noticeId: nonEmptyStr.max(200),
        input: z.record(z.string(), z.unknown()),
      })
      .strict(),
  ]),
  generateDriveEligibilityShortlist: z.tuple([uuidStr]),
  autoShortlistDriveApplicants: z.tuple([uuidStr]),
  scanAndQueueDeadlineReminders: noArgsSchema,
  reviewStudentDocument: z.tuple([
    z
      .object({
        documentId: uuidStr,
        status: z.enum(["verified", "rejected", "pending"]),
      })
      .passthrough(),
  ]),
  reviewOfferApproval: z.tuple([
    z
      .object({
        offerId: uuidStr,
        approved: z.boolean(),
      })
      .passthrough(),
  ]),
  reviewDriveApproval: z.tuple([
    z
      .object({
        driveId: uuidStr,
        action: z.enum(["approved", "rejected"]),
      })
      .passthrough(),
  ]),

  // Compliance & Student Data Lifecycle
  getMyConsentStatus: noArgsSchema,
  recordMyConsent: z.tuple([
    z
      .object({
        policyType: z.enum(["privacy_notice", "terms_of_service", "optional_analytics"]),
        granted: z.boolean(),
      })
      .strict(),
  ]),
  exportMyPersonalData: noArgsSchema,
  submitMyErasureRequest: z
    .tuple([
      z
        .object({
          reason: optionalNullableStr(1000),
          scope: z.enum(["personal_profile_and_documents", "full_account_anonymization"]).optional(),
        })
        .strict(),
    ])
    .or(noArgsSchema),
  getMyErasureRequests: noArgsSchema,
  getAdminErasureRequests: z
    .tuple([z.enum(["pending", "under_review", "approved", "completing", "rejected", "completed"]).nullable().optional()])
    .or(noArgsSchema),
  reviewErasureRequest: z.tuple([
    z
      .object({
        requestId: uuidStr,
        nextStatus: z.enum(["under_review", "approved", "rejected", "completed"]),
        reviewNotes: optionalNullableStr(1000),
      })
      .strict(),
  ]),
  retryErasureExternalOperations: z.tuple([
    z
      .object({
        requestId: uuidStr,
      })
      .strict(),
  ]),
  resolveErasureExternalOperation: z.tuple([
    z
      .object({
        operationId: uuidStr,
        resolutionNotes: nonEmptyStr.max(1000),
      })
      .strict(),
  ]),
};

export function validateRpcArgs(action: string, args: unknown[]): { valid: true } | { valid: false; error: string } {
  const schema = RPC_ARG_SCHEMAS[action];
  if (!schema) {
    return {
      valid: false,
      error: `Validation schema missing for action '${action}'.`,
    };
  }

  const parsed = schema.safeParse(args);
  if (!parsed.success) {
    const firstIssue = parsed.error.issues[0];
    const path = firstIssue?.path?.length ? `args[${firstIssue.path.join(".")}]` : "args";
    return {
      valid: false,
      error: `Invalid input for '${action}' (${path}): ${firstIssue?.message || "Validation failed"}`,
    };
  }
  return { valid: true };
}
