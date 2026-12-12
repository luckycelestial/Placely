import { z } from "zod";
import { AppError } from "@/shared/errors/api-error";

export const QUESTION_TYPES = [
  "SHORT_TEXT",
  "LONG_TEXT",
  "RADIO",
  "CHECKBOX",
  "DROPDOWN",
  "NUMBER",
  "EMAIL",
  "PHONE",
  "DATE",
] as const;

export type QuestionType = (typeof QUESTION_TYPES)[number];

export const CHOICE_QUESTION_TYPES: ReadonlySet<QuestionType> = new Set([
  "RADIO",
  "CHECKBOX",
  "DROPDOWN",
]);

export const questionValidationSchema = z
  .object({
    minLength: z.number().int().min(0).max(10_000).optional(),
    maxLength: z.number().int().min(1).max(20_000).optional(),
    minValue: z.number().finite().optional(),
    maxValue: z.number().finite().optional(),
  })
  .strict()
  .refine(
    (v) =>
      v.minLength === undefined ||
      v.maxLength === undefined ||
      v.minLength <= v.maxLength,
    { message: "minLength cannot exceed maxLength" }
  )
  .refine(
    (v) =>
      v.minValue === undefined ||
      v.maxValue === undefined ||
      v.minValue <= v.maxValue,
    { message: "minValue cannot exceed maxValue" }
  );

export type QuestionValidation = z.infer<typeof questionValidationSchema>;

export const formQuestionSchema = z
  .object({
    id: z.string().trim().min(1).max(64),
    type: z.enum(QUESTION_TYPES),
    title: z.string().trim().min(1, "Question title is required").max(300),
    description: z.string().trim().max(1000).optional().default(""),
    placeholder: z.string().trim().max(200).optional().default(""),
    required: z.boolean().default(false),
    options: z.array(z.string().trim().min(1).max(200)).max(100).optional(),
    validation: questionValidationSchema.optional(),
  })
  .strict()
  .superRefine((q, ctx) => {
    if (CHOICE_QUESTION_TYPES.has(q.type)) {
      if (!q.options || q.options.length === 0) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `${q.type} questions require at least one option`,
          path: ["options"],
        });
      }
    }
  });

export type FormQuestion = z.infer<typeof formQuestionSchema>;

export const formQuestionsArraySchema = z
  .array(formQuestionSchema)
  .max(100, "A form cannot exceed 100 questions")
  .superRefine((questions, ctx) => {
    const seen = new Set<string>();
    questions.forEach((q, idx) => {
      if (seen.has(q.id)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `Duplicate question id "${q.id}"`,
          path: [idx, "id"],
        });
      }
      seen.add(q.id);
    });
  });

export const formTargetTypeSchema = z.enum(["ALL", "TARGETED"]);

export const createFormSchema = z
  .object({
    title: z.string().trim().min(1, "Form title is required").max(200),
    description: z.string().trim().max(2000).nullable().optional(),
    questions: formQuestionsArraySchema.default([]),
    targetType: formTargetTypeSchema.default("ALL"),
    targetDepartments: z.array(z.string().trim().min(1).max(50)).max(50).nullable().optional(),
    targetYears: z.array(z.number().int().min(2000).max(2100)).max(20).nullable().optional(),
    targetStudentIds: z.array(z.string().uuid()).max(500).nullable().optional(),
    allowViewOwnResponse: z.boolean().default(true),
    deadline: z.string().datetime({ offset: true }).nullable().optional(),
  })
  .strict();

export const updateFormSchema = z
  .object({
    title: z.string().trim().min(1, "Form title is required").max(200).optional(),
    description: z.string().trim().max(2000).nullable().optional(),
    questions: formQuestionsArraySchema.optional(),
    targetType: formTargetTypeSchema.optional(),
    targetDepartments: z.array(z.string().trim().min(1).max(50)).max(50).nullable().optional(),
    targetYears: z.array(z.number().int().min(2000).max(2100)).max(20).nullable().optional(),
    targetStudentIds: z.array(z.string().uuid()).max(500).nullable().optional(),
    allowViewOwnResponse: z.boolean().optional(),
    deadline: z.string().datetime({ offset: true }).nullable().optional(),
  })
  .strict();

export type CreateFormInput = z.infer<typeof createFormSchema>;
export type UpdateFormInput = z.infer<typeof updateFormSchema>;

export type FormAnswerValue = string | number | string[];
export type FormAnswersMap = Record<string, FormAnswerValue>;

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE_RE = /^[+]?[\d\s\-().]{7,20}$/;

function isEmptyAnswer(val: unknown): boolean {
  if (val === undefined || val === null) return true;
  if (typeof val === "string") return val.trim() === "";
  if (Array.isArray(val)) return val.length === 0;
  return false;
}

/**
 * Strictly validates student-submitted answers against a published form's question schema.
 * Rejects unknown question IDs, missing required fields, invalid types/ranges, and invalid options.
 */
export function validateFormAnswers(
  questions: FormQuestion[],
  rawAnswers: unknown
): FormAnswersMap {
  if (!rawAnswers || typeof rawAnswers !== "object" || Array.isArray(rawAnswers)) {
    throw new AppError("Answers payload must be a JSON object.", 400, "VALIDATION_ERROR");
  }

  const input = rawAnswers as Record<string, unknown>;
  const questionById = new Map(questions.map((q) => [q.id, q]));

  // Reject unknown question IDs (protects against injection / mass assignment)
  for (const key of Object.keys(input)) {
    if (!questionById.has(key)) {
      throw new AppError(`Unknown question ID: ${key}`, 400, "VALIDATION_ERROR");
    }
  }

  const normalized: FormAnswersMap = {};

  for (const q of questions) {
    const raw = input[q.id];

    if (isEmptyAnswer(raw)) {
      if (q.required) {
        throw new AppError(`"${q.title}" is required.`, 400, "VALIDATION_ERROR");
      }
      continue;
    }

    switch (q.type) {
      case "SHORT_TEXT":
      case "LONG_TEXT": {
        if (typeof raw !== "string") {
          throw new AppError(`"${q.title}" must be text.`, 400, "VALIDATION_ERROR");
        }
        const trimmed = raw.trim();
        const maxLen = q.validation?.maxLength ?? (q.type === "SHORT_TEXT" ? 500 : 10_000);
        const minLen = q.validation?.minLength ?? 0;
        if (trimmed.length < minLen) {
          throw new AppError(
            `"${q.title}" must be at least ${minLen} characters.`,
            400,
            "VALIDATION_ERROR"
          );
        }
        if (trimmed.length > maxLen) {
          throw new AppError(
            `"${q.title}" must be at most ${maxLen} characters.`,
            400,
            "VALIDATION_ERROR"
          );
        }
        normalized[q.id] = trimmed;
        break;
      }

      case "EMAIL": {
        if (typeof raw !== "string") {
          throw new AppError(`"${q.title}" must be an email address.`, 400, "VALIDATION_ERROR");
        }
        const trimmed = raw.trim();
        if (!EMAIL_RE.test(trimmed) || trimmed.length > 254) {
          throw new AppError(`"${q.title}" must be a valid email address.`, 400, "VALIDATION_ERROR");
        }
        normalized[q.id] = trimmed;
        break;
      }

      case "PHONE": {
        if (typeof raw !== "string") {
          throw new AppError(`"${q.title}" must be a phone number.`, 400, "VALIDATION_ERROR");
        }
        const trimmed = raw.trim();
        if (!PHONE_RE.test(trimmed)) {
          throw new AppError(`"${q.title}" must be a valid phone number.`, 400, "VALIDATION_ERROR");
        }
        normalized[q.id] = trimmed;
        break;
      }

      case "NUMBER": {
        const num = typeof raw === "number" ? raw : typeof raw === "string" ? Number(raw.trim()) : NaN;
        if (!Number.isFinite(num)) {
          throw new AppError(`"${q.title}" must be a valid number.`, 400, "VALIDATION_ERROR");
        }
        if (q.validation?.minValue !== undefined && num < q.validation.minValue) {
          throw new AppError(
            `"${q.title}" must be at least ${q.validation.minValue}.`,
            400,
            "VALIDATION_ERROR"
          );
        }
        if (q.validation?.maxValue !== undefined && num > q.validation.maxValue) {
          throw new AppError(
            `"${q.title}" must be at most ${q.validation.maxValue}.`,
            400,
            "VALIDATION_ERROR"
          );
        }
        normalized[q.id] = num;
        break;
      }

      case "DATE": {
        if (typeof raw !== "string") {
          throw new AppError(`"${q.title}" must be a date string.`, 400, "VALIDATION_ERROR");
        }
        const trimmed = raw.trim();
        const parsedTime = Date.parse(trimmed);
        if (Number.isNaN(parsedTime)) {
          throw new AppError(`"${q.title}" must be a valid date.`, 400, "VALIDATION_ERROR");
        }
        normalized[q.id] = trimmed;
        break;
      }

      case "RADIO":
      case "DROPDOWN": {
        if (typeof raw !== "string") {
          throw new AppError(`"${q.title}" must be a selected option.`, 400, "VALIDATION_ERROR");
        }
        const allowed = new Set(q.options ?? []);
        if (!allowed.has(raw)) {
          throw new AppError(`"${q.title}" has an invalid option.`, 400, "VALIDATION_ERROR");
        }
        normalized[q.id] = raw;
        break;
      }

      case "CHECKBOX": {
        if (!Array.isArray(raw)) {
          throw new AppError(`"${q.title}" must be a list of selected options.`, 400, "VALIDATION_ERROR");
        }
        const allowed = new Set(q.options ?? []);
        const unique: string[] = [];
        const seen = new Set<string>();
        for (const item of raw) {
          if (typeof item !== "string" || !allowed.has(item)) {
            throw new AppError(`"${q.title}" contains an invalid option.`, 400, "VALIDATION_ERROR");
          }
          if (!seen.has(item)) {
            seen.add(item);
            unique.push(item);
          }
        }
        if (q.required && unique.length === 0) {
          throw new AppError(`"${q.title}" requires at least one selection.`, 400, "VALIDATION_ERROR");
        }
        normalized[q.id] = unique;
        break;
      }
    }
  }

  return normalized;
}
