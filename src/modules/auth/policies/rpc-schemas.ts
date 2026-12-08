import "server-only";
import { z } from "zod";

const uuidStr = z.string().uuid("Invalid UUID identifier.");
const nonEmptyStr = z.string().trim().min(1, "Required string cannot be empty.");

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
  turnstileToken: z.string().optional(),
});

/**
 * Per-action Zod argument validators (tuple of positional args).
 * Object schemas use .passthrough() so optional UI fields remain compatible.
 */
export const RPC_ARG_SCHEMAS: Record<string, z.ZodType<unknown[]>> = {
  applyToDrive: z.tuple([uuidStr, uuidStr]),
  applyToDriveWithForm: z.tuple([
    z
      .object({
        studentId: uuidStr,
        driveId: uuidStr,
      })
      .passthrough(),
  ]),
  acceptOffer: z.tuple([uuidStr, uuidStr]),
  setOfferJoiningDate: z.tuple([
    uuidStr,
    uuidStr,
    uuidStr,
    nonEmptyStr,
    z.union([z.string(), z.number()]),
    nonEmptyStr,
  ]),
  createStudent: z.tuple([
    z
      .object({
        name: nonEmptyStr,
        regNo: nonEmptyStr,
        dept: nonEmptyStr,
      })
      .passthrough(),
  ]),
  deleteStudent: z.tuple([uuidStr]),
  deleteDrive: z.tuple([uuidStr]),
  deleteCompany: z.tuple([uuidStr]),
  deleteOffer: z.tuple([uuidStr]),
  deleteStudentProject: z.tuple([uuidStr]),
  deleteStudentDocument: z.tuple([uuidStr]),
  transitionApplication: z.tuple([
    z
      .object({
        applicationId: uuidStr,
        targetStageId: nonEmptyStr,
      })
      .passthrough(),
  ]),
  bulkTransitionApplications: z.tuple([
    z
      .object({
        applicationIds: z.array(uuidStr).min(1),
        targetStageId: nonEmptyStr,
      })
      .passthrough(),
  ]),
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
  enqueueJob: z.tuple([nonEmptyStr, z.record(z.string(), z.unknown())]).rest(z.unknown()),
  updateSettingByKey: z.tuple([nonEmptyStr, z.unknown()]),
};

export function validateRpcArgs(action: string, args: unknown[]): { valid: true } | { valid: false; error: string } {
  const schema = RPC_ARG_SCHEMAS[action];
  if (!schema) return { valid: true };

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
