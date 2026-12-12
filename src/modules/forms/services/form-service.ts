import { Prisma } from "@prisma/client";
import { prisma } from "@/infrastructure/database/prisma";
import { AppError } from "@/shared/errors/api-error";
import {
  CreateFormInput,
  FormAnswersMap,
  FormQuestion,
  UpdateFormInput,
  formQuestionsArraySchema,
  validateFormAnswers,
} from "../schemas/form-schema";

export type FormStatus = "DRAFT" | "PUBLISHED" | "CLOSED";

type TargetingForm = {
  targetType: string;
  targetDepartments: Prisma.JsonValue | null;
  targetYears: Prisma.JsonValue | null;
  targetStudentIds: Prisma.JsonValue | null;
};

type StudentIdentity = {
  id: string;
  department: string;
  year: number;
};

function parseStringArray(val: Prisma.JsonValue | null | undefined): string[] {
  if (!Array.isArray(val)) return [];
  return val.filter((v): v is string => typeof v === "string");
}

function parseNumberArray(val: Prisma.JsonValue | null | undefined): number[] {
  if (!Array.isArray(val)) return [];
  return val.filter((v): v is number => typeof v === "number" && Number.isFinite(v));
}

export function parseQuestionsJson(val: Prisma.JsonValue | null | undefined): FormQuestion[] {
  const parsed = formQuestionsArraySchema.safeParse(val ?? []);
  return parsed.success ? parsed.data : [];
}

/**
 * Determines whether a student satisfies a form's targeting rules.
 * If targetType === 'ALL', every authenticated student is eligible.
 * If targetType === 'TARGETED', every non-empty targeting dimension (departments, years, explicit studentIds) must match.
 */
export function isStudentEligibleForForm(
  form: TargetingForm,
  student: StudentIdentity
): boolean {
  if (form.targetType !== "TARGETED") return true;

  const depts = parseStringArray(form.targetDepartments);
  const years = parseNumberArray(form.targetYears);
  const studentIds = parseStringArray(form.targetStudentIds);

  // If TARGETED was selected with no criteria at all, deny by default (fail-closed)
  if (depts.length === 0 && years.length === 0 && studentIds.length === 0) {
    return false;
  }

  if (depts.length > 0 && !depts.includes(student.department)) {
    return false;
  }
  if (years.length > 0 && !years.includes(student.year)) {
    return false;
  }
  if (studentIds.length > 0 && !studentIds.includes(student.id)) {
    return false;
  }

  return true;
}

async function writeFormAuditLog(
  tx: Prisma.TransactionClient,
  actorUserId: string,
  entityId: string,
  action: string,
  oldData?: unknown,
  newData?: unknown
) {
  await tx.auditLog.create({
    data: {
      actorUserId,
      entityType: "placement_form",
      entityId,
      action,
      oldDataJson: oldData === undefined ? Prisma.JsonNull : (oldData as Prisma.InputJsonValue),
      newDataJson: newData === undefined ? Prisma.JsonNull : (newData as Prisma.InputJsonValue),
    },
  });
}

// ============================================================================
// STAFF OPERATIONS
// ============================================================================

export async function listAdminForms(filters?: { status?: string; search?: string }) {
  const where: Prisma.PlacementFormWhereInput = { deletedAt: null };
  if (filters?.status && ["DRAFT", "PUBLISHED", "CLOSED"].includes(filters.status)) {
    where.status = filters.status;
  }
  if (filters?.search?.trim()) {
    const q = filters.search.trim();
    where.OR = [
      { title: { contains: q, mode: "insensitive" } },
      { description: { contains: q, mode: "insensitive" } },
    ];
  }

  const forms = await prisma.placementForm.findMany({
    where,
    orderBy: [{ updatedAt: "desc" }],
    include: {
      createdBy: { select: { id: true, name: true, email: true } },
      _count: { select: { responses: true } },
    },
  });

  return forms.map((f) => ({
    ...f,
    questionCount: parseQuestionsJson(f.questions).length,
    responseCount: f._count.responses,
  }));
}

export async function getAdminFormById(formId: string) {
  const form = await prisma.placementForm.findFirst({
    where: { id: formId, deletedAt: null },
    include: {
      createdBy: { select: { id: true, name: true, email: true } },
      _count: { select: { responses: true } },
    },
  });
  if (!form) {
    throw new AppError("Form not found.", 404, "NOT_FOUND");
  }
  return {
    ...form,
    questions: parseQuestionsJson(form.questions),
    publishedQuestions: form.publishedQuestions ? parseQuestionsJson(form.publishedQuestions) : null,
    targetDepartments: parseStringArray(form.targetDepartments),
    targetYears: parseNumberArray(form.targetYears),
    targetStudentIds: parseStringArray(form.targetStudentIds),
    responseCount: form._count.responses,
  };
}

export async function createForm(actorUserId: string, input: CreateFormInput) {
  return prisma.$transaction(async (tx) => {
    const form = await tx.placementForm.create({
      data: {
        title: input.title,
        description: input.description ?? null,
        status: "DRAFT",
        schemaVersion: 1,
        questions: input.questions as unknown as Prisma.InputJsonValue,
        targetType: input.targetType,
        targetDepartments: input.targetDepartments
          ? (input.targetDepartments as Prisma.InputJsonValue)
          : Prisma.JsonNull,
        targetYears: input.targetYears
          ? (input.targetYears as Prisma.InputJsonValue)
          : Prisma.JsonNull,
        targetStudentIds: input.targetStudentIds
          ? (input.targetStudentIds as Prisma.InputJsonValue)
          : Prisma.JsonNull,
        allowViewOwnResponse: input.allowViewOwnResponse,
        deadline: input.deadline ? new Date(input.deadline) : null,
        createdByUserId: actorUserId,
      },
    });

    await writeFormAuditLog(tx, actorUserId, form.id, "FORM_CREATED", undefined, {
      title: form.title,
      status: form.status,
    });

    return form;
  });
}

export async function updateForm(actorUserId: string, formId: string, input: UpdateFormInput) {
  return prisma.$transaction(async (tx) => {
    const existing = await tx.placementForm.findFirst({
      where: { id: formId, deletedAt: null },
    });
    if (!existing) {
      throw new AppError("Form not found.", 404, "NOT_FOUND");
    }

    // Published/closed forms have a frozen schema so existing submissions cannot be silently invalidated.
    if (existing.status !== "DRAFT" && input.questions !== undefined) {
      throw new AppError(
        "Unpublish the form to DRAFT (or duplicate it) before editing questions so existing submissions remain valid.",
        409,
        "CONFLICT"
      );
    }

    const updated = await tx.placementForm.update({
      where: { id: formId },
      data: {
        ...(input.title !== undefined ? { title: input.title } : {}),
        ...(input.description !== undefined ? { description: input.description } : {}),
        ...(input.questions !== undefined
          ? { questions: input.questions as unknown as Prisma.InputJsonValue }
          : {}),
        ...(input.targetType !== undefined ? { targetType: input.targetType } : {}),
        ...(input.targetDepartments !== undefined
          ? {
              targetDepartments: input.targetDepartments
                ? (input.targetDepartments as Prisma.InputJsonValue)
                : Prisma.JsonNull,
            }
          : {}),
        ...(input.targetYears !== undefined
          ? {
              targetYears: input.targetYears
                ? (input.targetYears as Prisma.InputJsonValue)
                : Prisma.JsonNull,
            }
          : {}),
        ...(input.targetStudentIds !== undefined
          ? {
              targetStudentIds: input.targetStudentIds
                ? (input.targetStudentIds as Prisma.InputJsonValue)
                : Prisma.JsonNull,
            }
          : {}),
        ...(input.allowViewOwnResponse !== undefined
          ? { allowViewOwnResponse: input.allowViewOwnResponse }
          : {}),
        ...(input.deadline !== undefined
          ? { deadline: input.deadline ? new Date(input.deadline) : null }
          : {}),
      },
    });

    await writeFormAuditLog(
      tx,
      actorUserId,
      formId,
      "FORM_UPDATED",
      { title: existing.title, status: existing.status },
      { title: updated.title, status: updated.status }
    );

    return updated;
  });
}

export async function publishForm(actorUserId: string, formId: string) {
  return prisma.$transaction(async (tx) => {
    const existing = await tx.placementForm.findFirst({
      where: { id: formId, deletedAt: null },
    });
    if (!existing) {
      throw new AppError("Form not found.", 404, "NOT_FOUND");
    }
    const questions = parseQuestionsJson(existing.questions);
    if (questions.length === 0) {
      throw new AppError("Add at least one question before publishing.", 400, "VALIDATION_ERROR");
    }

    const nextVersion =
      existing.publishedAt !== null ? existing.schemaVersion + 1 : existing.schemaVersion;

    const updated = await tx.placementForm.update({
      where: { id: formId },
      data: {
        status: "PUBLISHED",
        schemaVersion: nextVersion,
        publishedQuestions: existing.questions as Prisma.InputJsonValue,
        publishedAt: new Date(),
        closedAt: null,
      },
    });

    await writeFormAuditLog(tx, actorUserId, formId, "FORM_PUBLISHED", undefined, {
      schemaVersion: updated.schemaVersion,
      questionCount: questions.length,
    });

    return updated;
  });
}

export async function unpublishForm(actorUserId: string, formId: string) {
  return prisma.$transaction(async (tx) => {
    const existing = await tx.placementForm.findFirst({
      where: { id: formId, deletedAt: null },
    });
    if (!existing) {
      throw new AppError("Form not found.", 404, "NOT_FOUND");
    }

    const updated = await tx.placementForm.update({
      where: { id: formId },
      data: { status: "DRAFT" },
    });

    await writeFormAuditLog(tx, actorUserId, formId, "FORM_UNPUBLISHED");
    return updated;
  });
}

export async function closeForm(actorUserId: string, formId: string) {
  return prisma.$transaction(async (tx) => {
    const existing = await tx.placementForm.findFirst({
      where: { id: formId, deletedAt: null },
    });
    if (!existing) {
      throw new AppError("Form not found.", 404, "NOT_FOUND");
    }
    if (existing.status === "DRAFT") {
      throw new AppError("Cannot close a draft form.", 409, "CONFLICT");
    }

    const updated = await tx.placementForm.update({
      where: { id: formId },
      data: { status: "CLOSED", closedAt: new Date() },
    });

    await writeFormAuditLog(tx, actorUserId, formId, "FORM_CLOSED");
    return updated;
  });
}

export async function reopenForm(actorUserId: string, formId: string) {
  return prisma.$transaction(async (tx) => {
    const existing = await tx.placementForm.findFirst({
      where: { id: formId, deletedAt: null },
    });
    if (!existing) {
      throw new AppError("Form not found.", 404, "NOT_FOUND");
    }
    if (existing.status !== "CLOSED") {
      throw new AppError("Only closed forms can be reopened.", 409, "CONFLICT");
    }

    const updated = await tx.placementForm.update({
      where: { id: formId },
      data: { status: "PUBLISHED", closedAt: null },
    });

    await writeFormAuditLog(tx, actorUserId, formId, "FORM_REOPENED");
    return updated;
  });
}

export async function duplicateForm(actorUserId: string, formId: string) {
  return prisma.$transaction(async (tx) => {
    const existing = await tx.placementForm.findFirst({
      where: { id: formId, deletedAt: null },
    });
    if (!existing) {
      throw new AppError("Form not found.", 404, "NOT_FOUND");
    }

    const copy = await tx.placementForm.create({
      data: {
        title: `${existing.title} (Copy)`.slice(0, 200),
        description: existing.description,
        status: "DRAFT",
        schemaVersion: 1,
        questions: existing.questions as Prisma.InputJsonValue,
        publishedQuestions: Prisma.JsonNull,
        targetType: existing.targetType,
        targetDepartments: existing.targetDepartments ?? Prisma.JsonNull,
        targetYears: existing.targetYears ?? Prisma.JsonNull,
        targetStudentIds: existing.targetStudentIds ?? Prisma.JsonNull,
        allowViewOwnResponse: existing.allowViewOwnResponse,
        deadline: null,
        createdByUserId: actorUserId,
      },
    });

    await writeFormAuditLog(tx, actorUserId, copy.id, "FORM_DUPLICATED", {
      sourceFormId: existing.id,
    });
    return copy;
  });
}

export async function deleteForm(actorUserId: string, formId: string) {
  return prisma.$transaction(async (tx) => {
    const existing = await tx.placementForm.findFirst({
      where: { id: formId, deletedAt: null },
    });
    if (!existing) {
      throw new AppError("Form not found.", 404, "NOT_FOUND");
    }

    await tx.placementForm.update({
      where: { id: formId },
      data: { deletedAt: new Date() },
    });

    await writeFormAuditLog(tx, actorUserId, formId, "FORM_DELETED");
  });
}

export async function listFormResponses(
  formId: string,
  options?: { page?: number; limit?: number; search?: string; department?: string; year?: number }
) {
  const form = await getAdminFormById(formId);
  const page = Math.max(1, options?.page ?? 1);
  const limit = Math.min(100, Math.max(1, options?.limit ?? 25));

  const studentWhere: Prisma.StudentWhereInput = {};
  if (options?.department?.trim()) {
    studentWhere.department = options.department.trim();
  }
  if (options?.year !== undefined && Number.isFinite(options.year)) {
    studentWhere.year = options.year;
  }
  if (options?.search?.trim()) {
    const q = options.search.trim();
    studentWhere.OR = [
      { name: { contains: q, mode: "insensitive" } },
      { registerNumber: { contains: q, mode: "insensitive" } },
      { rollNumber: { contains: q, mode: "insensitive" } },
    ];
  }

  const where: Prisma.FormResponseWhereInput = {
    formId,
    ...(Object.keys(studentWhere).length > 0 ? { student: studentWhere } : {}),
  };

  const [totalFiltered, totalAll, responses] = await Promise.all([
    prisma.formResponse.count({ where }),
    prisma.formResponse.count({ where: { formId } }),
    prisma.formResponse.findMany({
      where,
      orderBy: [{ submittedAt: "desc" }],
      skip: (page - 1) * limit,
      take: limit,
      include: {
        student: {
          select: {
            id: true,
            name: true,
            registerNumber: true,
            rollNumber: true,
            department: true,
            year: true,
            collegeEmail: true,
          },
        },
      },
    }),
  ]);

  return {
    form,
    totalAll,
    totalFiltered,
    page,
    limit,
    totalPages: Math.max(1, Math.ceil(totalFiltered / limit)),
    responses,
  };
}

export async function getFormResponseById(formId: string, responseId: string) {
  const response = await prisma.formResponse.findFirst({
    where: { id: responseId, formId },
    include: {
      student: {
        select: {
          id: true,
          name: true,
          registerNumber: true,
          rollNumber: true,
          department: true,
          year: true,
          collegeEmail: true,
        },
      },
    },
  });
  if (!response) {
    throw new AppError("Response not found.", 404, "NOT_FOUND");
  }
  return response;
}

export async function getFormResponsesForExport(
  formId: string,
  options?: { search?: string; department?: string; year?: number }
) {
  const form = await getAdminFormById(formId);
  const studentWhere: Prisma.StudentWhereInput = {};
  if (options?.department?.trim()) studentWhere.department = options.department.trim();
  if (options?.year !== undefined && Number.isFinite(options.year)) studentWhere.year = options.year;
  if (options?.search?.trim()) {
    const q = options.search.trim();
    studentWhere.OR = [
      { name: { contains: q, mode: "insensitive" } },
      { registerNumber: { contains: q, mode: "insensitive" } },
      { rollNumber: { contains: q, mode: "insensitive" } },
    ];
  }

  const where: Prisma.FormResponseWhereInput = {
    formId,
    ...(Object.keys(studentWhere).length > 0 ? { student: studentWhere } : {}),
  };

  // Stream in batches of 500 via cursor to avoid holding huge raw payloads unnecessarily
  const batchSize = 500;
  const rows: Array<{
    id: string;
    submittedAt: Date;
    schemaVersion: number;
    answers: Prisma.JsonValue;
    student: {
      name: string | null;
      registerNumber: string;
      rollNumber: string | null;
      department: string;
      year: number;
      collegeEmail: string | null;
    };
  }> = [];

  let cursorId: string | undefined;
  while (true) {
    const batch = await prisma.formResponse.findMany({
      where,
      orderBy: [{ submittedAt: "asc" }, { id: "asc" }],
      take: batchSize,
      ...(cursorId ? { skip: 1, cursor: { id: cursorId } } : {}),
      select: {
        id: true,
        submittedAt: true,
        schemaVersion: true,
        answers: true,
        student: {
          select: {
            name: true,
            registerNumber: true,
            rollNumber: true,
            department: true,
            year: true,
            collegeEmail: true,
          },
        },
      },
    });
    if (batch.length === 0) break;
    rows.push(...batch);
    if (batch.length < batchSize) break;
    cursorId = batch[batch.length - 1].id;
  }

  const questions = form.publishedQuestions ?? form.questions;
  return { form, questions, rows };
}

// ============================================================================
// STUDENT OPERATIONS
// ============================================================================

export async function listStudentForms(studentId: string) {
  const student = await prisma.student.findFirst({
    where: { id: studentId, deletedAt: null },
    select: { id: true, department: true, year: true },
  });
  if (!student) {
    throw new AppError("Student profile not found.", 404, "NOT_FOUND");
  }

  const [forms, myResponses] = await Promise.all([
    prisma.placementForm.findMany({
      where: {
        deletedAt: null,
        status: { in: ["PUBLISHED", "CLOSED"] },
      },
      orderBy: [{ publishedAt: "desc" }, { createdAt: "desc" }],
    }),
    prisma.formResponse.findMany({
      where: { studentId },
      select: { formId: true, submittedAt: true },
    }),
  ]);

  const responseByFormId = new Map(myResponses.map((r) => [r.formId, r.submittedAt]));
  const now = new Date();

  return forms
    .filter((f) => isStudentEligibleForForm(f, student))
    .map((f) => {
      const submittedAt = responseByFormId.get(f.id) ?? null;
      const isExpired = f.deadline !== null && now > f.deadline;
      return {
        id: f.id,
        title: f.title,
        description: f.description,
        status: f.status,
        deadline: f.deadline,
        publishedAt: f.publishedAt,
        allowViewOwnResponse: f.allowViewOwnResponse,
        questionCount: parseQuestionsJson(f.publishedQuestions ?? f.questions).length,
        hasSubmitted: submittedAt !== null,
        submittedAt,
        isExpired,
      };
    });
}

export async function getStudentFormDetail(formId: string, studentId: string) {
  const [student, form] = await Promise.all([
    prisma.student.findFirst({
      where: { id: studentId, deletedAt: null },
      select: { id: true, department: true, year: true },
    }),
    prisma.placementForm.findFirst({
      where: {
        id: formId,
        deletedAt: null,
        status: { in: ["PUBLISHED", "CLOSED"] },
      },
    }),
  ]);

  if (!student) {
    throw new AppError("Student profile not found.", 404, "NOT_FOUND");
  }
  if (!form) {
    throw new AppError("Form not found.", 404, "NOT_FOUND");
  }
  if (!isStudentEligibleForForm(form, student)) {
    throw new AppError("You are not eligible to access this form.", 403, "FORBIDDEN");
  }

  const existingResponse = await prisma.formResponse.findUnique({
    where: { formId_studentId: { formId, studentId } },
    select: { id: true, answers: true, submittedAt: true, schemaVersion: true },
  });

  const questions = parseQuestionsJson(form.publishedQuestions ?? form.questions);
  const isExpired = form.deadline !== null && new Date() > form.deadline;

  return {
    id: form.id,
    title: form.title,
    description: form.description,
    status: form.status,
    schemaVersion: form.schemaVersion,
    questions,
    deadline: form.deadline,
    publishedAt: form.publishedAt,
    allowViewOwnResponse: form.allowViewOwnResponse,
    isExpired,
    hasSubmitted: existingResponse !== null,
    submittedAt: existingResponse?.submittedAt ?? null,
    ownResponse:
      existingResponse && form.allowViewOwnResponse
        ? {
            id: existingResponse.id,
            submittedAt: existingResponse.submittedAt,
            schemaVersion: existingResponse.schemaVersion,
            answers: existingResponse.answers as FormAnswersMap,
          }
        : null,
  };
}

export async function submitStudentFormResponse(
  formId: string,
  studentId: string,
  actorUserId: string,
  rawAnswers: unknown
) {
  try {
    return await prisma.$transaction(async (tx) => {
      const [student, form] = await Promise.all([
        tx.student.findFirst({
          where: { id: studentId, deletedAt: null },
          select: { id: true, department: true, year: true },
        }),
        tx.placementForm.findFirst({
          where: { id: formId, deletedAt: null },
        }),
      ]);

      if (!student) {
        throw new AppError("Student profile not found.", 404, "NOT_FOUND");
      }
      if (!form || form.status === "DRAFT") {
        throw new AppError("Form is not available.", 404, "NOT_FOUND");
      }
      if (!isStudentEligibleForForm(form, student)) {
        throw new AppError("You are not eligible to submit this form.", 403, "FORBIDDEN");
      }
      if (form.status === "CLOSED") {
        throw new AppError("This form is closed and no longer accepting responses.", 409, "CONFLICT");
      }
      if (form.deadline && new Date() > form.deadline) {
        throw new AppError("The submission deadline for this form has passed.", 409, "CONFLICT");
      }

      const existing = await tx.formResponse.findUnique({
        where: { formId_studentId: { formId, studentId } },
        select: { id: true },
      });
      if (existing) {
        throw new AppError("You have already submitted a response to this form.", 409, "CONFLICT");
      }

      const questions = parseQuestionsJson(form.publishedQuestions ?? form.questions);
      const validatedAnswers = validateFormAnswers(questions, rawAnswers);

      const created = await tx.formResponse.create({
        data: {
          formId,
          studentId,
          schemaVersion: form.schemaVersion,
          answers: validatedAnswers as unknown as Prisma.InputJsonValue,
        },
      });

      await writeFormAuditLog(tx, actorUserId, formId, "FORM_RESPONSE_SUBMITTED", undefined, {
        responseId: created.id,
        studentId,
        schemaVersion: created.schemaVersion,
      });

      return created;
    });
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
      throw new AppError("You have already submitted a response to this form.", 409, "CONFLICT");
    }
    throw err;
  }
}
