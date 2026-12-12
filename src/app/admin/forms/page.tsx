"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import {
  LuCopy,
  LuFileText,
  LuLock,
  LuPlus,
  LuSearch,
  LuTrash2,
  LuUsers,
} from "react-icons/lu";

interface AdminFormSummary {
  id: string;
  title: string;
  description: string | null;
  status: "DRAFT" | "PUBLISHED" | "CLOSED";
  schemaVersion: number;
  targetType: string;
  deadline: string | null;
  updatedAt: string;
  questionCount: number;
  responseCount: number;
}

export default function AdminFormsPage() {
  const router = useRouter();
  const [forms, setForms] = useState<AdminFormSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState<string>("ALL");
  const [search, setSearch] = useState("");
  const [deleteTarget, setDeleteTarget] = useState<AdminFormSummary | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const loadForms = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (statusFilter !== "ALL") params.set("status", statusFilter);
      if (search.trim()) params.set("search", search.trim());
      const res = await fetch(`/api/forms?${params.toString()}`);
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to load forms.");
      setForms(json.data || []);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to load forms.");
    } finally {
      setLoading(false);
    }
  }, [statusFilter, search]);

  useEffect(() => {
    const t = setTimeout(() => {
      loadForms();
    }, 200);
    return () => clearTimeout(t);
  }, [loadForms]);

  const handleDuplicate = async (formId: string) => {
    setBusyId(formId);
    try {
      const res = await fetch(`/api/forms/${formId}/action`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "duplicate" }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to duplicate form.");
      toast.success("Form duplicated as draft.");
      if (json.data?.id) {
        router.push(`/admin/forms/${json.data.id}/edit`);
      } else {
        loadForms();
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Duplicate failed.");
    } finally {
      setBusyId(null);
    }
  };

  const handleCloseForm = async (formId: string) => {
    setBusyId(formId);
    try {
      const res = await fetch(`/api/forms/${formId}/action`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "close" }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to close form.");
      toast.success("Form closed.");
      loadForms();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Close failed.");
    } finally {
      setBusyId(null);
    }
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    setBusyId(deleteTarget.id);
    try {
      const res = await fetch(`/api/forms/${deleteTarget.id}`, {
        method: "DELETE",
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to delete form.");
      toast.success("Form deleted.");
      setDeleteTarget(null);
      loadForms();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Delete failed.");
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-6 pb-10">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl md:text-4xl font-black tracking-tight text-foreground">
            Student <span className="text-primary">Forms.</span>
          </h1>
          <p className="mt-1 text-sm text-muted">
            Build Google Forms-style surveys, target departments or batches, and export responses.
          </p>
        </div>
        <Link href="/admin/forms/new" className="btn-primary py-3 px-5 text-xs sm:text-sm shrink-0">
          <LuPlus size={16} />
          Create Form
        </Link>
      </div>

      {/* Filters */}
      <div className="app-card p-4 flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3">
        <div className="flex items-center gap-2 flex-wrap">
          {["ALL", "DRAFT", "PUBLISHED", "CLOSED"].map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => setStatusFilter(st)}
              className={`rounded-xl px-3.5 py-1.5 text-xs font-bold transition-colors ${
                statusFilter === st
                  ? "bg-foreground text-white"
                  : "bg-background text-muted hover:text-foreground border border-border-subtle"
              }`}
            >
              {st}
            </button>
          ))}
        </div>

        <div className="relative w-full md:w-72">
          <LuSearch size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-muted" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search forms..."
            className="w-full rounded-xl border border-border-subtle bg-background pl-9 pr-3 py-2 text-xs focus:border-primary focus:outline-none"
          />
        </div>
      </div>

      {/* Forms Grid */}
      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {[1, 2, 3].map((i) => (
            <div key={i} className="app-card p-6 h-44 animate-pulse bg-surface" />
          ))}
        </div>
      ) : forms.length === 0 ? (
        <div className="app-card p-12 text-center space-y-3">
          <LuFileText size={32} className="mx-auto text-muted" />
          <h3 className="font-display text-lg font-bold text-foreground">No forms found</h3>
          <p className="text-xs text-muted max-w-md mx-auto">
            Create your first placement form to collect structured responses from students.
          </p>
          <Link href="/admin/forms/new" className="btn-primary py-2.5 px-5 text-xs inline-flex">
            <LuPlus size={15} />
            Create New Form
          </Link>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {forms.map((f) => (
            <div key={f.id} className="app-card p-5 flex flex-col justify-between gap-4">
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold uppercase ${
                      f.status === "PUBLISHED"
                        ? "bg-emerald-100 text-emerald-800"
                        : f.status === "CLOSED"
                          ? "bg-amber-100 text-amber-800"
                          : "bg-slate-100 text-slate-700"
                    }`}
                  >
                    {f.status}
                  </span>
                  <span className="text-[11px] font-semibold text-muted">
                    v{f.schemaVersion} • {f.targetType}
                  </span>
                </div>

                <Link
                  href={`/admin/forms/${f.id}/edit`}
                  className="block font-display text-lg font-black text-foreground hover:text-primary transition-colors line-clamp-1"
                >
                  {f.title}
                </Link>

                {f.description && (
                  <p className="text-xs text-muted line-clamp-2">{f.description}</p>
                )}

                <div className="flex items-center gap-4 text-xs font-semibold text-muted pt-1">
                  <span>{f.questionCount} questions</span>
                  <span>{f.responseCount} responses</span>
                </div>
                {f.deadline && (
                  <p className="text-[11px] text-muted">
                    Deadline: {new Date(f.deadline).toLocaleString()}
                  </p>
                )}
              </div>

              <div className="pt-3 border-t border-border-subtle flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-2">
                  <Link
                    href={`/admin/forms/${f.id}/edit`}
                    className="btn-outline py-1.5 px-3 text-xs"
                  >
                    Edit
                  </Link>
                  <Link
                    href={`/admin/forms/${f.id}/responses`}
                    className="btn-secondary py-1.5 px-3 text-xs"
                  >
                    <LuUsers size={13} />
                    Responses
                  </Link>
                </div>

                <div className="flex items-center gap-1">
                  {f.status === "PUBLISHED" && (
                    <button
                      type="button"
                      title="Close submissions"
                      disabled={busyId === f.id}
                      onClick={() => handleCloseForm(f.id)}
                      className="p-1.5 rounded-lg hover:bg-amber-50 text-amber-700"
                    >
                      <LuLock size={14} />
                    </button>
                  )}
                  <button
                    type="button"
                    title="Duplicate form"
                    disabled={busyId === f.id}
                    onClick={() => handleDuplicate(f.id)}
                    className="p-1.5 rounded-lg hover:bg-background text-muted"
                  >
                    <LuCopy size={14} />
                  </button>
                  <button
                    type="button"
                    title="Delete form"
                    disabled={busyId === f.id}
                    onClick={() => setDeleteTarget(f)}
                    className="p-1.5 rounded-lg hover:bg-red-50 text-red-600"
                  >
                    <LuTrash2 size={14} />
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Custom Delete Confirmation Modal (no native window.confirm) */}
      {deleteTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
          <div className="bg-surface rounded-[28px] border border-border-subtle shadow-2xl w-full max-w-md p-6 space-y-4">
            <h3 className="font-display text-lg font-black text-foreground">
              Delete Form?
            </h3>
            <p className="text-sm text-muted">
              Are you sure you want to delete <strong>{deleteTarget.title}</strong>? Students will no longer be able to access it.
            </p>
            <div className="flex justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="btn-outline py-2 px-4 text-xs"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={busyId === deleteTarget.id}
                onClick={confirmDelete}
                className="btn-primary py-2 px-4 text-xs"
              >
                {busyId === deleteTarget.id ? "Deleting..." : "Delete Form"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
