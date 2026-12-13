"use client";

import { useCallback, useEffect, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import { toast } from "sonner";
import {
  LuDownload,
  LuEye,
  LuSearch,
  LuUsers,
  LuX,
} from "react-icons/lu";
import { DEFAULT_DEPARTMENTS } from "@/shared/constants/departments";
import { getBatchDetails } from "@/shared/utils/batch-utils";
import { SearchableSelect } from "@/shared/components/ui/SearchableSelect";
import type { FormQuestion } from "@/modules/forms/schemas/form-schema";

interface ResponseStudent {
  id: string;
  name: string | null;
  registerNumber: string;
  rollNumber: string | null;
  department: string;
  year: number;
  collegeEmail: string | null;
}

interface FormResponseRow {
  id: string;
  schemaVersion: number;
  submittedAt: string;
  answers: Record<string, unknown>;
  student: ResponseStudent;
}

interface ResponsesPayload {
  form: {
    id: string;
    title: string;
    status: string;
    schemaVersion: number;
    deadline: string | null;
    questions: FormQuestion[];
    publishedQuestions: FormQuestion[] | null;
  };
  totalAll: number;
  totalFiltered: number;
  page: number;
  limit: number;
  totalPages: number;
  responses: FormResponseRow[];
}

const CURRENT_YEAR = new Date().getFullYear();
const BATCH_YEARS = [CURRENT_YEAR, CURRENT_YEAR + 1, CURRENT_YEAR + 2, CURRENT_YEAR + 3];

export default function AdminFormResponsesPage() {
  const params = useParams<{ id: string }>();
  const formId = params?.id;

  const [data, setData] = useState<ResponsesPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const [department, setDepartment] = useState("");
  const [year, setYear] = useState("");
  const [selectedResponse, setSelectedResponse] = useState<FormResponseRow | null>(null);

  const loadResponses = useCallback(async () => {
    if (!formId) return;
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      qs.set("page", String(page));
      qs.set("limit", "25");
      if (search.trim()) qs.set("search", search.trim());
      if (department) qs.set("department", department);
      if (year) qs.set("year", year);

      const res = await fetch(`/api/forms/${formId}/responses?${qs.toString()}`);
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to load responses.");
      setData(json.data);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to load responses.");
    } finally {
      setLoading(false);
    }
  }, [formId, page, search, department, year]);

  useEffect(() => {
    const t = setTimeout(() => {
      loadResponses();
    }, 200);
    return () => clearTimeout(t);
  }, [loadResponses]);

  const buildExportUrl = (format: "xlsx" | "csv") => {
    const qs = new URLSearchParams();
    qs.set("format", format);
    if (search.trim()) qs.set("search", search.trim());
    if (department) qs.set("department", department);
    if (year) qs.set("year", year);
    return `/api/forms/${formId}/export?${qs.toString()}`;
  };

  const questions = data?.form.publishedQuestions ?? data?.form.questions ?? [];

  return (
    <div className="space-y-6 pb-12">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5 mb-2">
            <Link href="/admin/forms" className="btn-outline py-1.5 px-3 text-xs">
              ← Forms
            </Link>
            {formId && (
              <Link href={`/admin/forms/${formId}/edit`} className="btn-outline py-1.5 px-3 text-xs">
                Edit Form
              </Link>
            )}
          </div>
          <h1 className="font-display text-2xl md:text-3xl font-black tracking-tight text-foreground">
            {data?.form.title || "Form"} <span className="text-primary">Responses.</span>
          </h1>
        </div>

        <div className="flex items-center gap-2.5 flex-wrap">
          <a href={buildExportUrl("csv")} className="btn-outline py-2.5 px-4 text-xs">
            <LuDownload size={14} />
            Export CSV
          </a>
          <a href={buildExportUrl("xlsx")} className="btn-primary py-2.5 px-4 text-xs">
            <LuDownload size={14} />
            Export Excel (.xlsx)
          </a>
        </div>
      </div>

      {/* Stats Row */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="app-card p-5">
          <p className="text-[11px] font-bold uppercase tracking-wider text-muted">
            Total Submissions
          </p>
          <p className="mt-1 font-display text-3xl font-black text-foreground">
            {data?.totalAll ?? 0}
          </p>
        </div>
        <div className="app-card p-5">
          <p className="text-[11px] font-bold uppercase tracking-wider text-muted">
            Filtered Matches
          </p>
          <p className="mt-1 font-display text-3xl font-black text-foreground">
            {data?.totalFiltered ?? 0}
          </p>
        </div>
        <div className="app-card p-5">
          <p className="text-[11px] font-bold uppercase tracking-wider text-muted">
            Form Status
          </p>
          <p className="mt-1 font-display text-xl font-black text-primary">
            {data?.form.status ?? "—"}
          </p>
        </div>
        <div className="app-card p-5">
          <p className="text-[11px] font-bold uppercase tracking-wider text-muted">
            Schema Version
          </p>
          <p className="mt-1 font-display text-xl font-black text-foreground">
            v{data?.form.schemaVersion ?? 1}
          </p>
        </div>
      </div>

      {/* Filter Bar */}
      <div className="app-card p-4 grid grid-cols-1 md:grid-cols-4 gap-3">
        <div className="relative md:col-span-2">
          <LuSearch size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-muted" />
          <input
            type="text"
            value={search}
            onChange={(e) => {
              setPage(1);
              setSearch(e.target.value);
            }}
            placeholder="Search student name, register no, or roll no..."
            className="w-full rounded-xl border border-border-subtle bg-background pl-9 pr-3 py-2 text-xs focus:border-primary focus:outline-none"
          />
        </div>

        <SearchableSelect
          value={department}
          searchable={false}
          onChange={(val) => {
            setPage(1);
            setDepartment(val);
          }}
          options={[
            { value: "", label: "All Departments" },
            ...DEFAULT_DEPARTMENTS.map((d) => ({ value: d, label: d })),
          ]}
          triggerClassName="rounded-xl bg-background px-3 py-2 text-xs"
        />

        <SearchableSelect
          value={year}
          searchable={false}
          onChange={(val) => {
            setPage(1);
            setYear(val);
          }}
          options={[
            { value: "", label: "All Batches" },
            ...BATCH_YEARS.map((yr) => ({
              value: String(yr),
              label: getBatchDetails(yr, false).formatLabel,
            })),
          ]}
          triggerClassName="rounded-xl bg-background px-3 py-2 text-xs"
        />
      </div>

      {/* Responses Table */}
      <div className="app-card overflow-hidden">
        {loading ? (
          <div className="p-10 text-center text-sm text-muted">Loading responses...</div>
        ) : !data || data.responses.length === 0 ? (
          <div className="p-12 text-center space-y-2">
            <LuUsers size={28} className="mx-auto text-muted" />
            <p className="text-sm font-semibold text-foreground">No submissions found</p>
            <p className="text-xs text-muted">
              Student responses will appear here once submitted.
            </p>
          </div>
        ) : (
          <>
            <div className="md:hidden divide-y divide-border-subtle">
              {data.responses.map((resp) => (
                <div
                  key={resp.id}
                  onClick={() => setSelectedResponse(resp)}
                  className="p-4 flex items-center justify-between gap-3 active:bg-background/60 cursor-pointer"
                >
                  <div className="min-w-0 space-y-1">
                    <p className="font-bold text-sm text-foreground truncate">
                      {resp.student.name || "Unnamed Student"}
                    </p>
                    <p className="text-[11px] font-mono text-muted truncate">
                      {resp.student.registerNumber} • {resp.student.department}
                    </p>
                    <p className="text-[10px] text-muted">
                      {new Date(resp.submittedAt).toLocaleString()}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setSelectedResponse(resp);
                    }}
                    className="btn-outline py-2 px-3 min-h-[40px] text-xs inline-flex shrink-0"
                  >
                    <LuEye size={14} />
                    View
                  </button>
                </div>
              ))}
            </div>

            <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-background border-b border-border-subtle text-muted uppercase tracking-wider">
                <tr>
                  <th className="px-4 py-3 font-bold">Student</th>
                  <th className="px-4 py-3 font-bold">Register No</th>
                  <th className="px-4 py-3 font-bold">Department & Batch</th>
                  <th className="px-4 py-3 font-bold">Submitted At</th>
                  <th className="px-4 py-3 font-bold text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border-subtle">
                {data.responses.map((resp) => (
                  <tr key={resp.id} className="hover:bg-background/60">
                    <td className="px-4 py-3 font-bold text-foreground">
                      {resp.student.name || "Unnamed Student"}
                    </td>
                    <td className="px-4 py-3 font-mono text-muted">
                      {resp.student.registerNumber}
                    </td>
                    <td className="px-4 py-3 text-muted">
                      {resp.student.department} •{" "}
                      {getBatchDetails(resp.student.year, false).formatLabel}
                    </td>
                    <td className="px-4 py-3 text-muted">
                      {new Date(resp.submittedAt).toLocaleString()}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <button
                        type="button"
                        onClick={() => setSelectedResponse(resp)}
                        className="btn-outline py-1.5 px-3 text-xs inline-flex"
                      >
                        <LuEye size={13} />
                        View
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          </>
        )}

        {data && data.totalPages > 1 && (
          <div className="px-4 py-3 border-t border-border-subtle flex items-center justify-between text-xs">
            <span className="text-muted">
              Page {data.page} of {data.totalPages}
            </span>
            <div className="flex gap-2">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="btn-outline py-1.5 px-3 text-xs disabled:opacity-40"
              >
                Previous
              </button>
              <button
                type="button"
                disabled={page >= data.totalPages}
                onClick={() => setPage((p) => p + 1)}
                className="btn-outline py-1.5 px-3 text-xs disabled:opacity-40"
              >
                Next
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Individual Response Modal */}
      {selectedResponse && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
          <div className="bg-surface rounded-[28px] border border-border-subtle shadow-2xl w-full max-w-2xl max-h-[85vh] flex flex-col overflow-hidden">
            <div className="flex items-center justify-between px-6 py-4 border-b border-border-subtle">
              <div>
                <h3 className="font-display text-lg font-black text-foreground">
                  {selectedResponse.student.name || selectedResponse.student.registerNumber}
                </h3>
                <p className="text-xs text-muted">
                  {selectedResponse.student.registerNumber} •{" "}
                  {selectedResponse.student.department} • Submitted{" "}
                  {new Date(selectedResponse.submittedAt).toLocaleString()}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedResponse(null)}
                className="p-2 rounded-xl hover:bg-background text-muted"
              >
                <LuX size={18} />
              </button>
            </div>

            <div className="p-6 overflow-y-auto space-y-4">
              {questions.map((q, idx) => {
                const raw = selectedResponse.answers[q.id];
                const display = Array.isArray(raw)
                  ? raw.join(", ")
                  : raw === undefined || raw === null || raw === ""
                    ? "—"
                    : String(raw);
                return (
                  <div
                    key={q.id}
                    className="rounded-2xl border border-border-subtle bg-background p-4"
                  >
                    <p className="text-xs font-bold text-muted">
                      {idx + 1}. {q.title}
                    </p>
                    <p className="mt-1.5 text-sm font-semibold text-foreground whitespace-pre-wrap">
                      {display}
                    </p>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
