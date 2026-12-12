/**
 * Question type registry adapted from pedroestevaodev/form-builder-nextjs (MIT License)
 * and tailored to Placely's form schema and design system.
 */
import type { IconType } from "react-icons";
import {
  LuAlignLeft,
  LuCalendar,
  LuChevronDown,
  LuHash,
  LuList,
  LuListChecks,
  LuMail,
  LuPhone,
  LuType,
} from "react-icons/lu";
import {
  CHOICE_QUESTION_TYPES,
  type FormQuestion,
  type QuestionType,
} from "../schemas/form-schema";

export interface QuestionTypeMeta {
  type: QuestionType;
  label: string;
  shortLabel: string;
  description: string;
  icon: IconType;
}

export const QUESTION_TYPE_REGISTRY: QuestionTypeMeta[] = [
  {
    type: "SHORT_TEXT",
    label: "Short Answer",
    shortLabel: "Short Text",
    description: "Single-line text response",
    icon: LuType,
  },
  {
    type: "LONG_TEXT",
    label: "Paragraph",
    shortLabel: "Paragraph",
    description: "Multi-line detailed answer",
    icon: LuAlignLeft,
  },
  {
    type: "RADIO",
    label: "Multiple Choice (Single)",
    shortLabel: "Radio",
    description: "Select one option from a list",
    icon: LuList,
  },
  {
    type: "CHECKBOX",
    label: "Checkboxes (Multiple)",
    shortLabel: "Checkboxes",
    description: "Select one or more options",
    icon: LuListChecks,
  },
  {
    type: "DROPDOWN",
    label: "Dropdown",
    shortLabel: "Dropdown",
    description: "Select one option from a menu",
    icon: LuChevronDown,
  },
  {
    type: "NUMBER",
    label: "Number",
    shortLabel: "Number",
    description: "Numeric value with optional min/max",
    icon: LuHash,
  },
  {
    type: "EMAIL",
    label: "Email",
    shortLabel: "Email",
    description: "Validated email address",
    icon: LuMail,
  },
  {
    type: "PHONE",
    label: "Phone Number",
    shortLabel: "Phone",
    description: "Contact phone number",
    icon: LuPhone,
  },
  {
    type: "DATE",
    label: "Date",
    shortLabel: "Date",
    description: "Calendar date picker",
    icon: LuCalendar,
  },
];

export const QUESTION_META_BY_TYPE: Record<QuestionType, QuestionTypeMeta> =
  Object.fromEntries(QUESTION_TYPE_REGISTRY.map((m) => [m.type, m])) as Record<
    QuestionType,
    QuestionTypeMeta
  >;

export function createDefaultQuestion(type: QuestionType): FormQuestion {
  const id =
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? `q_${crypto.randomUUID().slice(0, 8)}`
      : `q_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;

  const meta = QUESTION_META_BY_TYPE[type];
  const base: FormQuestion = {
    id,
    type,
    title: `Untitled ${meta.shortLabel}`,
    description: "",
    placeholder: "",
    required: false,
  };

  if (CHOICE_QUESTION_TYPES.has(type)) {
    base.options = ["Option 1", "Option 2"];
  }

  return base;
}
