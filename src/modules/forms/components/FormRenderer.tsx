"use client";

import { useState } from "react";
import { SearchableSelect } from "@/shared/components/ui/SearchableSelect";
import type { FormAnswerValue, FormAnswersMap, FormQuestion } from "../schemas/form-schema";

interface FormRendererProps {
  title: string;
  description?: string | null;
  questions: FormQuestion[];
  initialAnswers?: FormAnswersMap;
  readOnly?: boolean;
  submitLabel?: string;
  submitting?: boolean;
  onSubmit?: (answers: FormAnswersMap) => Promise<void> | void;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE_RE = /^[+]?[\d\s\-().]{7,20}$/;

function validateSingleQuestion(q: FormQuestion, val: FormAnswerValue | undefined): string | null {
  const isEmpty =
    val === undefined ||
    val === null ||
    (typeof val === "string" && val.trim() === "") ||
    (Array.isArray(val) && val.length === 0);

  if (isEmpty) {
    return q.required ? "This field is required." : null;
  }

  switch (q.type) {
    case "SHORT_TEXT":
    case "LONG_TEXT": {
      const str = String(val).trim();
      if (q.validation?.minLength !== undefined && str.length < q.validation.minLength) {
        return `Minimum ${q.validation.minLength} characters required.`;
      }
      if (q.validation?.maxLength !== undefined && str.length > q.validation.maxLength) {
        return `Maximum ${q.validation.maxLength} characters allowed.`;
      }
      return null;
    }
    case "EMAIL":
      return EMAIL_RE.test(String(val).trim()) ? null : "Please enter a valid email address.";
    case "PHONE":
      return PHONE_RE.test(String(val).trim()) ? null : "Please enter a valid phone number.";
    case "NUMBER": {
      const num = typeof val === "number" ? val : Number(String(val).trim());
      if (!Number.isFinite(num)) return "Please enter a valid number.";
      if (q.validation?.minValue !== undefined && num < q.validation.minValue) {
        return `Value must be at least ${q.validation.minValue}.`;
      }
      if (q.validation?.maxValue !== undefined && num > q.validation.maxValue) {
        return `Value must be at most ${q.validation.maxValue}.`;
      }
      return null;
    }
    case "DATE":
      return Number.isNaN(Date.parse(String(val))) ? "Please select a valid date." : null;
    case "RADIO":
    case "DROPDOWN":
      return (q.options ?? []).includes(String(val)) ? null : "Please select a valid option.";
    case "CHECKBOX": {
      const arr = Array.isArray(val) ? val : [];
      if (q.required && arr.length === 0) return "Select at least one option.";
      return null;
    }
  }
}

export function FormRenderer({
  title,
  description,
  questions,
  initialAnswers,
  readOnly = false,
  submitLabel = "Submit Response",
  submitting = false,
  onSubmit,
}: FormRendererProps) {
  const [answers, setAnswers] = useState<FormAnswersMap>(initialAnswers ?? {});
  const [errors, setErrors] = useState<Record<string, string>>({});

  const setAnswer = (qId: string, value: FormAnswerValue) => {
    if (readOnly) return;
    setAnswers((prev) => ({ ...prev, [qId]: value }));
    if (errors[qId]) {
      setErrors((prev) => {
        const next = { ...prev };
        delete next[qId];
        return next;
      });
    }
  };

  const toggleCheckbox = (qId: string, option: string) => {
    if (readOnly) return;
    const current = Array.isArray(answers[qId]) ? (answers[qId] as string[]) : [];
    const next = current.includes(option)
      ? current.filter((item) => item !== option)
      : [...current, option];
    setAnswer(qId, next);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (readOnly || !onSubmit) return;

    const nextErrors: Record<string, string> = {};
    const cleaned: FormAnswersMap = {};

    for (const q of questions) {
      const raw = answers[q.id];
      const err = validateSingleQuestion(q, raw);
      if (err) {
        nextErrors[q.id] = err;
        continue;
      }
      if (
        raw !== undefined &&
        raw !== null &&
        !(typeof raw === "string" && raw.trim() === "") &&
        !(Array.isArray(raw) && raw.length === 0)
      ) {
        cleaned[q.id] = q.type === "NUMBER" ? Number(raw) : raw;
      }
    }

    if (Object.keys(nextErrors).length > 0) {
      setErrors(nextErrors);
      return;
    }

    await onSubmit(cleaned);
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-5">
      {/* Form Header Card */}
      <div className="app-card p-6 md:p-8 border-t-4 border-t-primary">
        <h2 className="font-display text-2xl md:text-3xl font-black tracking-tight text-foreground">
          {title}
        </h2>
        {description && (
          <p className="mt-2 text-sm md:text-base text-muted whitespace-pre-wrap leading-relaxed">
            {description}
          </p>
        )}
        {!readOnly && (
          <p className="mt-4 text-xs font-semibold text-primary">
            * Indicates required question
          </p>
        )}
      </div>

      {questions.length === 0 && (
        <div className="app-card p-8 text-center text-sm text-muted">
          No questions have been added to this form yet.
        </div>
      )}

      {questions.map((q, index) => {
        const val = answers[q.id];
        const err = errors[q.id];

        return (
          <div
            key={q.id}
            className={`app-card p-5 md:p-6 transition-colors ${
              err ? "border-red-500 ring-1 ring-red-200" : ""
            }`}
          >
            <div className="mb-3">
              <label className="block text-sm md:text-base font-bold text-foreground">
                <span className="text-muted mr-1.5">{index + 1}.</span>
                {q.title}
                {q.required && <span className="text-primary ml-1">*</span>}
              </label>
              {q.description && (
                <p className="mt-1 text-xs md:text-sm text-muted">{q.description}</p>
              )}
            </div>

            {q.type === "SHORT_TEXT" && (
              <input
                type="text"
                disabled={readOnly}
                value={typeof val === "string" ? val : ""}
                onChange={(e) => setAnswer(q.id, e.target.value)}
                placeholder={q.placeholder || "Your answer"}
                className="w-full rounded-xl border border-border-subtle bg-background px-4 py-2.5 text-sm text-foreground focus:border-primary focus:outline-none disabled:opacity-75"
              />
            )}

            {q.type === "LONG_TEXT" && (
              <textarea
                rows={4}
                disabled={readOnly}
                value={typeof val === "string" ? val : ""}
                onChange={(e) => setAnswer(q.id, e.target.value)}
                placeholder={q.placeholder || "Your answer"}
                className="w-full rounded-xl border border-border-subtle bg-background px-4 py-2.5 text-sm text-foreground focus:border-primary focus:outline-none disabled:opacity-75"
              />
            )}

            {q.type === "NUMBER" && (
              <input
                type="number"
                step="any"
                disabled={readOnly}
                value={val !== undefined && val !== null ? String(val) : ""}
                onChange={(e) => setAnswer(q.id, e.target.value)}
                placeholder={q.placeholder || "Enter a number"}
                className="w-full rounded-xl border border-border-subtle bg-background px-4 py-2.5 text-sm text-foreground focus:border-primary focus:outline-none disabled:opacity-75"
              />
            )}

            {q.type === "EMAIL" && (
              <input
                type="email"
                disabled={readOnly}
                value={typeof val === "string" ? val : ""}
                onChange={(e) => setAnswer(q.id, e.target.value)}
                placeholder={q.placeholder || "name@sece.ac.in"}
                className="w-full rounded-xl border border-border-subtle bg-background px-4 py-2.5 text-sm text-foreground focus:border-primary focus:outline-none disabled:opacity-75"
              />
            )}

            {q.type === "PHONE" && (
              <input
                type="tel"
                disabled={readOnly}
                value={typeof val === "string" ? val : ""}
                onChange={(e) => setAnswer(q.id, e.target.value)}
                placeholder={q.placeholder || "+91 98765 43210"}
                className="w-full rounded-xl border border-border-subtle bg-background px-4 py-2.5 text-sm text-foreground focus:border-primary focus:outline-none disabled:opacity-75"
              />
            )}

            {q.type === "DATE" && (
              <input
                type="date"
                disabled={readOnly}
                value={typeof val === "string" ? val : ""}
                onChange={(e) => setAnswer(q.id, e.target.value)}
                className="w-full sm:w-64 rounded-xl border border-border-subtle bg-background px-4 py-2.5 text-sm text-foreground focus:border-primary focus:outline-none disabled:opacity-75"
              />
            )}

            {q.type === "DROPDOWN" && (
              <SearchableSelect
                disabled={readOnly}
                value={typeof val === "string" ? val : ""}
                placeholder="Choose an option..."
                searchable={(q.options ?? []).length > 6}
                onChange={(nextVal) => setAnswer(q.id, nextVal)}
                options={[
                  { value: "", label: "Choose an option..." },
                  ...(q.options ?? []).map((opt) => ({ value: opt, label: opt })),
                ]}
                triggerClassName="rounded-xl bg-background px-4 py-2.5 text-sm font-medium"
              />
            )}

            {q.type === "RADIO" && (
              <div className="space-y-2.5">
                {(q.options ?? []).map((opt) => (
                  <label
                    key={opt}
                    className={`flex items-center gap-3 rounded-xl border border-border-subtle px-4 py-2.5 text-sm cursor-pointer transition-colors ${
                      val === opt ? "bg-primary/5 border-primary font-semibold" : "hover:bg-background"
                    } ${readOnly ? "cursor-default" : ""}`}
                  >
                    <input
                      type="radio"
                      name={`radio_${q.id}`}
                      disabled={readOnly}
                      checked={val === opt}
                      onChange={() => setAnswer(q.id, opt)}
                      className="h-4 w-4 accent-primary"
                    />
                    <span className="text-foreground">{opt}</span>
                  </label>
                ))}
              </div>
            )}

            {q.type === "CHECKBOX" && (
              <div className="space-y-2.5">
                {(q.options ?? []).map((opt) => {
                  const selected = Array.isArray(val) && val.includes(opt);
                  return (
                    <label
                      key={opt}
                      className={`flex items-center gap-3 rounded-xl border border-border-subtle px-4 py-2.5 text-sm cursor-pointer transition-colors ${
                        selected ? "bg-primary/5 border-primary font-semibold" : "hover:bg-background"
                      } ${readOnly ? "cursor-default" : ""}`}
                    >
                      <input
                        type="checkbox"
                        disabled={readOnly}
                        checked={selected}
                        onChange={() => toggleCheckbox(q.id, opt)}
                        className="h-4 w-4 rounded accent-primary"
                      />
                      <span className="text-foreground">{opt}</span>
                    </label>
                  );
                })}
              </div>
            )}

            {err && (
              <p className="mt-2 text-xs font-semibold text-red-600">{err}</p>
            )}
          </div>
        );
      })}

      {!readOnly && onSubmit && questions.length > 0 && (
        <div className="flex justify-end pt-2">
          <button
            type="submit"
            disabled={submitting}
            className="btn-primary py-3 px-8 text-sm disabled:opacity-60"
          >
            {submitting ? "Submitting..." : submitLabel}
          </button>
        </div>
      )}
    </form>
  );
}
