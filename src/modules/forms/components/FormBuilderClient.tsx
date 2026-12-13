"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import {
  LuArrowDown,
  LuArrowUp,
  LuCalendar,
  LuCopy,
  LuEye,
  LuGripVertical,
  LuLock,
  LuLockOpen,
  LuPlus,
  LuSave,
  LuSend,
  LuTrash2,
  LuUsers,
  LuX,
} from "react-icons/lu";
import { DEFAULT_DEPARTMENTS } from "@/shared/constants/departments";
import { getBatchDetails } from "@/shared/utils/batch-utils";
import { SearchableSelect } from "@/shared/components/ui/SearchableSelect";
import {
  CHOICE_QUESTION_TYPES,
  type FormQuestion,
  type QuestionType,
} from "../schemas/form-schema";
import { FormRenderer } from "./FormRenderer";
import {
  QUESTION_META_BY_TYPE,
  QUESTION_TYPE_REGISTRY,
  createDefaultQuestion,
} from "./question-registry";

export interface AdminFormDetail {
  id: string;
  title: string;
  description: string | null;
  status: "DRAFT" | "PUBLISHED" | "CLOSED";
  schemaVersion: number;
  questions: FormQuestion[];
  publishedQuestions: FormQuestion[] | null;
  targetType: "ALL" | "TARGETED";
  targetDepartments: string[];
  targetYears: number[];
  targetStudentIds: string[];
  allowViewOwnResponse: boolean;
  deadline: string | null;
  responseCount: number;
}

const CURRENT_YEAR = new Date().getFullYear();
const BATCH_YEARS = [CURRENT_YEAR, CURRENT_YEAR + 1, CURRENT_YEAR + 2, CURRENT_YEAR + 3];

function toDatetimeLocalValue(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function FormBuilderClient({ initialForm }: { initialForm: AdminFormDetail }) {
  const router = useRouter();
  const [form, setForm] = useState<AdminFormDetail>(initialForm);
  const [selectedId, setSelectedId] = useState<string | null>(
    initialForm.questions[0]?.id ?? null
  );
  const [saving, setSaving] = useState(false);
  const [actionLoading, setActionLoading] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [dragPaletteType, setDragPaletteType] = useState<QuestionType | null>(null);

  const isDraft = form.status === "DRAFT";
  const selectedQuestion = form.questions.find((q) => q.id === selectedId) ?? null;

  const addQuestion = (type: QuestionType, insertAt?: number) => {
    if (!isDraft) {
      toast.error("Unpublish or duplicate this form before adding questions.");
      return;
    }
    const q = createDefaultQuestion(type);
    setForm((prev) => {
      const next = [...prev.questions];
      if (insertAt !== undefined && insertAt >= 0 && insertAt <= next.length) {
        next.splice(insertAt, 0, q);
      } else {
        next.push(q);
      }
      return { ...prev, questions: next };
    });
    setSelectedId(q.id);
  };

  const updateQuestion = (id: string, patch: Partial<FormQuestion>) => {
    if (!isDraft) return;
    setForm((prev) => ({
      ...prev,
      questions: prev.questions.map((q) => (q.id === id ? { ...q, ...patch } : q)),
    }));
  };

  const duplicateQuestion = (index: number) => {
    if (!isDraft) return;
    const source = form.questions[index];
    if (!source) return;
    const copy: FormQuestion = {
      ...source,
      id: createDefaultQuestion(source.type).id,
      title: `${source.title} (Copy)`,
      options: source.options ? [...source.options] : undefined,
      validation: source.validation ? { ...source.validation } : undefined,
    };
    setForm((prev) => {
      const next = [...prev.questions];
      next.splice(index + 1, 0, copy);
      return { ...prev, questions: next };
    });
    setSelectedId(copy.id);
  };

  const deleteQuestion = (index: number) => {
    if (!isDraft) return;
    const target = form.questions[index];
    setForm((prev) => {
      const next = prev.questions.filter((_, i) => i !== index);
      if (selectedId === target?.id) {
        setSelectedId(next[Math.max(0, index - 1)]?.id ?? null);
      }
      return { ...prev, questions: next };
    });
  };

  const moveQuestion = (fromIdx: number, toIdx: number) => {
    if (!isDraft) return;
    if (toIdx < 0 || toIdx >= form.questions.length || fromIdx === toIdx) return;
    setForm((prev) => {
      const next = [...prev.questions];
      const [moved] = next.splice(fromIdx, 1);
      next.splice(toIdx, 0, moved);
      return { ...prev, questions: next };
    });
  };

  const saveForm = async (silent = false): Promise<boolean> => {
    setSaving(true);
    try {
      const payload: Record<string, unknown> = {
        title: form.title.trim() || "Untitled Form",
        description: form.description ?? null,
        targetType: form.targetType,
        targetDepartments: form.targetType === "TARGETED" ? form.targetDepartments : null,
        targetYears: form.targetType === "TARGETED" ? form.targetYears : null,
        allowViewOwnResponse: form.allowViewOwnResponse,
        deadline: form.deadline ? new Date(form.deadline).toISOString() : null,
      };
      if (isDraft) {
        payload.questions = form.questions;
      }

      const res = await fetch(`/api/forms/${form.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json.error || "Failed to save form.");
      }
      if (!silent) toast.success("Form saved.");
      return true;
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to save form.");
      return false;
    } finally {
      setSaving(false);
    }
  };

  const runAction = async (
    action: "publish" | "unpublish" | "close" | "reopen" | "duplicate"
  ) => {
    if (action === "publish" && isDraft) {
      const saved = await saveForm(true);
      if (!saved) return;
    }

    setActionLoading(true);
    try {
      const res = await fetch(`/api/forms/${form.id}/action`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      });
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json.error || `Failed to ${action} form.`);
      }

      if (action === "duplicate" && json.data?.id) {
        toast.success("Form duplicated as a new draft.");
        router.push(`/admin/forms/${json.data.id}/edit`);
        return;
      }

      // Reload latest state from server
      const detailRes = await fetch(`/api/forms/${form.id}`);
      const detailJson = await detailRes.json();
      if (detailRes.ok && detailJson.data) {
        setForm(detailJson.data);
      }

      const labels: Record<string, string> = {
        publish: "Form published! Students can now submit responses.",
        unpublish: "Form moved back to DRAFT. You can edit questions now.",
        close: "Form closed. New submissions are blocked.",
        reopen: "Form reopened for student submissions.",
      };
      toast.success(labels[action] || "Action completed.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Action failed.");
    } finally {
      setActionLoading(false);
    }
  };

  const toggleDepartment = (dept: string) => {
    setForm((prev) => {
      const exists = prev.targetDepartments.includes(dept);
      return {
        ...prev,
        targetDepartments: exists
          ? prev.targetDepartments.filter((d) => d !== dept)
          : [...prev.targetDepartments, dept],
      };
    });
  };

  const toggleYear = (yr: number) => {
    setForm((prev) => {
      const exists = prev.targetYears.includes(yr);
      return {
        ...prev,
        targetYears: exists
          ? prev.targetYears.filter((y) => y !== yr)
          : [...prev.targetYears, yr],
      };
    });
  };

  return (
    <div className="space-y-6 pb-12">
      {/* Top Toolbar */}
      <div className="app-card p-4 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3 flex-wrap">
          <Link href="/admin/forms" className="btn-outline py-2 px-3.5 text-xs">
            ← All Forms
          </Link>
          <span
            className={`inline-flex items-center rounded-full px-3 py-1 text-xs font-bold uppercase tracking-wider ${
              form.status === "PUBLISHED"
                ? "bg-emerald-100 text-emerald-800"
                : form.status === "CLOSED"
                  ? "bg-amber-100 text-amber-800"
                  : "bg-slate-100 text-slate-700"
            }`}
          >
            {form.status}
          </span>
          <span className="text-xs font-semibold text-muted">
            Schema v{form.schemaVersion} • {form.responseCount} responses
          </span>
        </div>

        <div className="flex items-center gap-2.5 flex-wrap">
          <Link
            href={`/admin/forms/${form.id}/responses`}
            className="btn-outline py-2 px-3.5 text-xs"
          >
            <LuUsers size={15} />
            Responses ({form.responseCount})
          </Link>
          <button
            type="button"
            onClick={() => setPreviewOpen(true)}
            className="btn-outline py-2 px-3.5 text-xs"
          >
            <LuEye size={15} />
            Preview
          </button>
          <button
            type="button"
            onClick={() => saveForm(false)}
            disabled={saving || actionLoading}
            className="btn-secondary py-2 px-4 text-xs"
          >
            <LuSave size={15} />
            {saving ? "Saving..." : "Save"}
          </button>

          {form.status === "DRAFT" && (
            <button
              type="button"
              onClick={() => runAction("publish")}
              disabled={actionLoading || saving}
              className="btn-primary py-2 px-4 text-xs"
            >
              <LuSend size={15} />
              Publish
            </button>
          )}
          {form.status === "PUBLISHED" && (
            <>
              <button
                type="button"
                onClick={() => runAction("unpublish")}
                disabled={actionLoading}
                className="btn-outline py-2 px-3.5 text-xs"
              >
                Unpublish
              </button>
              <button
                type="button"
                onClick={() => runAction("close")}
                disabled={actionLoading}
                className="btn-primary py-2 px-4 text-xs"
              >
                <LuLock size={15} />
                Close Form
              </button>
            </>
          )}
          {form.status === "CLOSED" && (
            <button
              type="button"
              onClick={() => runAction("reopen")}
              disabled={actionLoading}
              className="btn-primary py-2 px-4 text-xs"
            >
              <LuLockOpen size={15} />
              Reopen
            </button>
          )}
        </div>
      </div>

      {!isDraft && (
        <div className="rounded-2xl border border-amber-300 bg-amber-50 px-5 py-3.5 text-xs md:text-sm text-amber-900 flex flex-wrap items-center justify-between gap-3">
          <span>
            <strong>Schema Locked ({form.status}):</strong> Questions are frozen to protect existing student submissions. You can still update the deadline or view settings, or click{" "}
            <strong>Unpublish</strong> / <strong>Duplicate</strong> to edit questions.
          </span>
          <button
            type="button"
            onClick={() => runAction("duplicate")}
            disabled={actionLoading}
            className="btn-outline py-1.5 px-3 text-xs bg-surface"
          >
            <LuCopy size={14} />
            Duplicate as Draft
          </button>
        </div>
      )}

      {/* 3-Pane Builder Layout */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Sidebar: Question Types + Form Settings */}
        <div className="lg:col-span-3 space-y-5">
          <div className="app-card p-4 space-y-3">
            <h3 className="text-xs font-extrabold uppercase tracking-wider text-muted">
              Add Question
            </h3>
            <div className="grid grid-cols-2 lg:grid-cols-1 gap-2">
              {QUESTION_TYPE_REGISTRY.map((meta) => {
                const Icon = meta.icon;
                return (
                  <button
                    key={meta.type}
                    type="button"
                    disabled={!isDraft}
                    draggable={isDraft}
                    onDragStart={() => setDragPaletteType(meta.type)}
                    onDragEnd={() => setDragPaletteType(null)}
                    onClick={() => addQuestion(meta.type)}
                    className="flex items-center gap-2.5 rounded-xl border border-border-subtle bg-background px-3 py-2 text-left text-xs font-semibold text-foreground hover:border-primary hover:bg-primary/5 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    <Icon size={15} className="text-primary shrink-0" />
                    <span className="truncate">{meta.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="app-card p-4 space-y-4">
            <h3 className="text-xs font-extrabold uppercase tracking-wider text-muted">
              Settings & Targeting
            </h3>

            <div>
              <label className="block text-xs font-bold text-foreground mb-1.5">
                <LuCalendar size={13} className="inline mr-1" />
                Submission Deadline
              </label>
              <input
                type="datetime-local"
                value={toDatetimeLocalValue(form.deadline)}
                onChange={(e) =>
                  setForm((prev) => ({
                    ...prev,
                    deadline: e.target.value ? new Date(e.target.value).toISOString() : null,
                  }))
                }
                className="w-full rounded-xl border border-border-subtle bg-background px-3 py-2 text-xs"
              />
            </div>

            <label className="flex items-center gap-2 text-xs font-medium text-foreground cursor-pointer">
              <input
                type="checkbox"
                checked={form.allowViewOwnResponse}
                onChange={(e) =>
                  setForm((prev) => ({ ...prev, allowViewOwnResponse: e.target.checked }))
                }
                className="h-4 w-4 accent-primary"
              />
              Allow students to view their submitted response
            </label>

            <div>
              <label className="block text-xs font-bold text-foreground mb-1.5">
                Audience Access
              </label>
              <SearchableSelect
                value={form.targetType}
                searchable={false}
                onChange={(val) =>
                  setForm((prev) => ({
                    ...prev,
                    targetType: val as "ALL" | "TARGETED",
                  }))
                }
                options={[
                  { value: "ALL", label: "All Students" },
                  { value: "TARGETED", label: "Targeted Departments / Batches" },
                ]}
                triggerClassName="rounded-xl bg-background px-3 py-2 text-xs"
              />
            </div>

            {form.targetType === "TARGETED" && (
              <div className="space-y-3 pt-1 border-t border-border-subtle">
                <div>
                  <p className="text-[11px] font-bold uppercase text-muted mb-1.5">
                    Departments
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {DEFAULT_DEPARTMENTS.map((dept) => {
                      const active = form.targetDepartments.includes(dept);
                      return (
                        <button
                          key={dept}
                          type="button"
                          onClick={() => toggleDepartment(dept)}
                          className={`rounded-lg px-2.5 py-1 text-[11px] font-bold border transition-colors ${
                            active
                              ? "bg-primary text-white border-primary"
                              : "bg-background text-muted border-border-subtle hover:border-foreground"
                          }`}
                        >
                          {dept}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div>
                  <p className="text-[11px] font-bold uppercase text-muted mb-1.5">
                    Batches
                  </p>
                  <div className="flex flex-col gap-1.5">
                    {BATCH_YEARS.map((yr) => {
                      const active = form.targetYears.includes(yr);
                      return (
                        <button
                          key={yr}
                          type="button"
                          onClick={() => toggleYear(yr)}
                          className={`rounded-lg px-2.5 py-1.5 text-left text-[11px] font-bold border transition-colors ${
                            active
                              ? "bg-primary text-white border-primary"
                              : "bg-background text-muted border-border-subtle hover:border-foreground"
                          }`}
                        >
                          {getBatchDetails(yr, false).formatLabel}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Center Canvas: Form Title + Draggable Questions */}
        <div
          className="lg:col-span-6 space-y-4"
          onDragOver={(e) => {
            if (isDraft && dragPaletteType) e.preventDefault();
          }}
          onDrop={(e) => {
            if (isDraft && dragPaletteType) {
              e.preventDefault();
              addQuestion(dragPaletteType);
              setDragPaletteType(null);
            }
          }}
        >
          <div className="app-card p-6 border-t-4 border-t-primary space-y-3">
            <input
              type="text"
              value={form.title}
              onChange={(e) => setForm((prev) => ({ ...prev, title: e.target.value }))}
              placeholder="Form Title"
              className="w-full font-display text-2xl font-black tracking-tight bg-transparent border-b border-transparent focus:border-border-subtle focus:outline-none pb-1"
            />
            <textarea
              rows={2}
              value={form.description ?? ""}
              onChange={(e) =>
                setForm((prev) => ({ ...prev, description: e.target.value }))
              }
              placeholder="Form description or instructions for students..."
              className="w-full text-sm text-muted bg-transparent border-b border-transparent focus:border-border-subtle focus:outline-none resize-none"
            />
          </div>

          {form.questions.length === 0 ? (
            <div className="app-card p-10 text-center space-y-3 border-dashed border-2">
              <p className="text-sm font-semibold text-muted">
                Drag a question type here or click any type on the left to start building.
              </p>
              {isDraft && (
                <button
                  type="button"
                  onClick={() => addQuestion("SHORT_TEXT")}
                  className="btn-primary py-2 px-4 text-xs"
                >
                  <LuPlus size={15} />
                  Add First Question
                </button>
              )}
            </div>
          ) : (
            form.questions.map((q, idx) => {
              const meta = QUESTION_META_BY_TYPE[q.type];
              const Icon = meta.icon;
              const isSelected = q.id === selectedId;

              return (
                <div
                  key={q.id}
                  draggable={isDraft}
                  onDragStart={() => setDragIndex(idx)}
                  onDragOver={(e) => {
                    if (isDraft) e.preventDefault();
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    if (!isDraft) return;
                    if (dragPaletteType) {
                      addQuestion(dragPaletteType, idx);
                      setDragPaletteType(null);
                    } else if (dragIndex !== null && dragIndex !== idx) {
                      moveQuestion(dragIndex, idx);
                      setDragIndex(null);
                    }
                  }}
                  onDragEnd={() => setDragIndex(null)}
                  onClick={() => setSelectedId(q.id)}
                  className={`app-card p-5 cursor-pointer transition-all ${
                    isSelected
                      ? "border-primary ring-2 ring-primary/15"
                      : "hover:border-foreground/30"
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-2.5 min-w-0">
                      {isDraft && (
                        <span
                          title="Drag to reorder"
                          className="text-muted cursor-grab active:cursor-grabbing shrink-0"
                        >
                          <LuGripVertical size={16} />
                        </span>
                      )}
                      <span className="inline-flex items-center gap-1.5 rounded-lg bg-background border border-border-subtle px-2 py-0.5 text-[11px] font-bold text-muted shrink-0">
                        <Icon size={12} className="text-primary" />
                        {meta.shortLabel}
                      </span>
                      <h4 className="font-bold text-sm text-foreground truncate">
                        {idx + 1}. {q.title}
                        {q.required && <span className="text-primary ml-1">*</span>}
                      </h4>
                    </div>

                    {isDraft && (
                      <div
                        className="flex items-center gap-1 shrink-0"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <button
                          type="button"
                          title="Move up"
                          disabled={idx === 0}
                          onClick={() => moveQuestion(idx, idx - 1)}
                          className="p-1.5 rounded-lg hover:bg-background text-muted disabled:opacity-30"
                        >
                          <LuArrowUp size={14} />
                        </button>
                        <button
                          type="button"
                          title="Move down"
                          disabled={idx === form.questions.length - 1}
                          onClick={() => moveQuestion(idx, idx + 1)}
                          className="p-1.5 rounded-lg hover:bg-background text-muted disabled:opacity-30"
                        >
                          <LuArrowDown size={14} />
                        </button>
                        <button
                          type="button"
                          title="Duplicate question"
                          onClick={() => duplicateQuestion(idx)}
                          className="p-1.5 rounded-lg hover:bg-background text-muted"
                        >
                          <LuCopy size={14} />
                        </button>
                        <button
                          type="button"
                          title="Delete question"
                          onClick={() => deleteQuestion(idx)}
                          className="p-1.5 rounded-lg hover:bg-red-50 text-red-600"
                        >
                          <LuTrash2 size={14} />
                        </button>
                      </div>
                    )}
                  </div>

                  {q.description && (
                    <p className="mt-1.5 text-xs text-muted pl-6">{q.description}</p>
                  )}

                  {CHOICE_QUESTION_TYPES.has(q.type) && q.options && (
                    <div className="mt-2.5 pl-6 flex flex-wrap gap-1.5">
                      {q.options.map((opt) => (
                        <span
                          key={opt}
                          className="rounded-md bg-background border border-border-subtle px-2 py-0.5 text-[11px] text-muted"
                        >
                          {opt}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>

        {/* Right Sidebar: Selected Question Properties */}
        <div className="lg:col-span-3">
          <div className="app-card p-4 space-y-4">
            <h3 className="text-xs font-extrabold uppercase tracking-wider text-muted">
              Question Properties
            </h3>

            {!selectedQuestion ? (
              <p className="text-xs text-muted">
                Select a question on the canvas to edit its label, options, and validation rules.
              </p>
            ) : (
              <div className="space-y-3.5">
                <div>
                  <label className="block text-xs font-bold text-foreground mb-1">
                    Question Title
                  </label>
                  <input
                    type="text"
                    disabled={!isDraft}
                    value={selectedQuestion.title}
                    onChange={(e) =>
                      updateQuestion(selectedQuestion.id, { title: e.target.value })
                    }
                    className="w-full rounded-xl border border-border-subtle bg-background px-3 py-2 text-xs disabled:opacity-60"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-foreground mb-1">
                    Helper Description
                  </label>
                  <textarea
                    rows={2}
                    disabled={!isDraft}
                    value={selectedQuestion.description ?? ""}
                    onChange={(e) =>
                      updateQuestion(selectedQuestion.id, { description: e.target.value })
                    }
                    className="w-full rounded-xl border border-border-subtle bg-background px-3 py-2 text-xs disabled:opacity-60"
                  />
                </div>

                {!CHOICE_QUESTION_TYPES.has(selectedQuestion.type) &&
                  selectedQuestion.type !== "DATE" && (
                    <div>
                      <label className="block text-xs font-bold text-foreground mb-1">
                        Placeholder
                      </label>
                      <input
                        type="text"
                        disabled={!isDraft}
                        value={selectedQuestion.placeholder ?? ""}
                        onChange={(e) =>
                          updateQuestion(selectedQuestion.id, {
                            placeholder: e.target.value,
                          })
                        }
                        className="w-full rounded-xl border border-border-subtle bg-background px-3 py-2 text-xs disabled:opacity-60"
                      />
                    </div>
                  )}

                <label className="flex items-center gap-2 text-xs font-bold text-foreground cursor-pointer">
                  <input
                    type="checkbox"
                    disabled={!isDraft}
                    checked={selectedQuestion.required}
                    onChange={(e) =>
                      updateQuestion(selectedQuestion.id, { required: e.target.checked })
                    }
                    className="h-4 w-4 accent-primary"
                  />
                  Required Question
                </label>

                {CHOICE_QUESTION_TYPES.has(selectedQuestion.type) && (
                  <div className="space-y-2 pt-2 border-t border-border-subtle">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-foreground">Options</span>
                      {isDraft && (
                        <button
                          type="button"
                          onClick={() => {
                            const opts = selectedQuestion.options ?? [];
                            updateQuestion(selectedQuestion.id, {
                              options: [...opts, `Option ${opts.length + 1}`],
                            });
                          }}
                          className="text-xs font-bold text-primary hover:underline"
                        >
                          + Add Option
                        </button>
                      )}
                    </div>
                    {(selectedQuestion.options ?? []).map((opt, optIdx) => (
                      <div key={optIdx} className="flex items-center gap-1.5">
                        <input
                          type="text"
                          disabled={!isDraft}
                          value={opt}
                          onChange={(e) => {
                            const next = [...(selectedQuestion.options ?? [])];
                            next[optIdx] = e.target.value;
                            updateQuestion(selectedQuestion.id, { options: next });
                          }}
                          className="flex-1 rounded-lg border border-border-subtle bg-background px-2.5 py-1.5 text-xs disabled:opacity-60"
                        />
                        {isDraft && (selectedQuestion.options?.length ?? 0) > 1 && (
                          <button
                            type="button"
                            onClick={() => {
                              const next = (selectedQuestion.options ?? []).filter(
                                (_, i) => i !== optIdx
                              );
                              updateQuestion(selectedQuestion.id, { options: next });
                            }}
                            className="p-1 text-red-600 hover:bg-red-50 rounded"
                          >
                            <LuX size={13} />
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}

                {(selectedQuestion.type === "SHORT_TEXT" ||
                  selectedQuestion.type === "LONG_TEXT") && (
                  <div className="grid grid-cols-2 gap-2 pt-2 border-t border-border-subtle">
                    <div>
                      <label className="block text-[11px] font-bold text-muted mb-1">
                        Min Length
                      </label>
                      <input
                        type="number"
                        min={0}
                        disabled={!isDraft}
                        value={selectedQuestion.validation?.minLength ?? ""}
                        onChange={(e) =>
                          updateQuestion(selectedQuestion.id, {
                            validation: {
                              ...selectedQuestion.validation,
                              minLength: e.target.value ? Number(e.target.value) : undefined,
                            },
                          })
                        }
                        className="w-full rounded-lg border border-border-subtle bg-background px-2.5 py-1.5 text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold text-muted mb-1">
                        Max Length
                      </label>
                      <input
                        type="number"
                        min={1}
                        disabled={!isDraft}
                        value={selectedQuestion.validation?.maxLength ?? ""}
                        onChange={(e) =>
                          updateQuestion(selectedQuestion.id, {
                            validation: {
                              ...selectedQuestion.validation,
                              maxLength: e.target.value ? Number(e.target.value) : undefined,
                            },
                          })
                        }
                        className="w-full rounded-lg border border-border-subtle bg-background px-2.5 py-1.5 text-xs"
                      />
                    </div>
                  </div>
                )}

                {selectedQuestion.type === "NUMBER" && (
                  <div className="grid grid-cols-2 gap-2 pt-2 border-t border-border-subtle">
                    <div>
                      <label className="block text-[11px] font-bold text-muted mb-1">
                        Min Value
                      </label>
                      <input
                        type="number"
                        step="any"
                        disabled={!isDraft}
                        value={selectedQuestion.validation?.minValue ?? ""}
                        onChange={(e) =>
                          updateQuestion(selectedQuestion.id, {
                            validation: {
                              ...selectedQuestion.validation,
                              minValue:
                                e.target.value !== "" ? Number(e.target.value) : undefined,
                            },
                          })
                        }
                        className="w-full rounded-lg border border-border-subtle bg-background px-2.5 py-1.5 text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold text-muted mb-1">
                        Max Value
                      </label>
                      <input
                        type="number"
                        step="any"
                        disabled={!isDraft}
                        value={selectedQuestion.validation?.maxValue ?? ""}
                        onChange={(e) =>
                          updateQuestion(selectedQuestion.id, {
                            validation: {
                              ...selectedQuestion.validation,
                              maxValue:
                                e.target.value !== "" ? Number(e.target.value) : undefined,
                            },
                          })
                        }
                        className="w-full rounded-lg border border-border-subtle bg-background px-2.5 py-1.5 text-xs"
                      />
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Preview Modal */}
      {previewOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
          <div className="bg-surface rounded-[28px] border border-border-subtle shadow-2xl w-full max-w-3xl max-h-[90vh] flex flex-col overflow-hidden">
            <div className="flex items-center justify-between px-6 py-4 border-b border-border-subtle">
              <div>
                <h3 className="font-display text-lg font-black text-foreground">
                  Student Form Preview
                </h3>
                <p className="text-xs text-muted">
                  Interactive validation preview (submissions are disabled here)
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPreviewOpen(false)}
                className="p-2 rounded-xl hover:bg-background text-muted"
              >
                <LuX size={18} />
              </button>
            </div>
            <div className="p-6 overflow-y-auto bg-background">
              <FormRenderer
                title={form.title}
                description={form.description}
                questions={form.questions}
                submitLabel="Validate Preview"
                onSubmit={() => {
                  toast.success("All preview validations passed!");
                }}
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
