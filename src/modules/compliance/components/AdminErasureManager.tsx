"use client";

import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { LuShieldCheck, LuClock } from "react-icons/lu";
import { db } from "@/shared/api-client";
import { SearchableSelect } from "@/shared/components/ui/SearchableSelect";
import type { ErasureRequestDTO, ErasureStatus } from "../types";

export function AdminErasureManager() {
  const [requests, setRequests] = useState<ErasureRequestDTO[]>([]);
  const [statusFilter, setStatusFilter] = useState<"" | ErasureStatus>("");
  const [loading, setLoading] = useState(true);
  const [reviewTarget, setReviewTarget] = useState<ErasureRequestDTO | null>(null);
  const [nextStatus, setNextStatus] = useState<Exclude<ErasureStatus, "pending">>("under_review");
  const [reviewNotes, setReviewNotes] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const loadRequests = useCallback(async () => {
    setLoading(true);
    try {
      const data = await (statusFilter
        ? db.getAdminErasureRequests(statusFilter)
        : db.getAdminErasureRequests());
      setRequests(Array.isArray(data) ? data : []);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to load erasure requests.");
    } finally {
      setLoading(false);
    }
  }, [statusFilter]);

  useEffect(() => {
    void loadRequests();
  }, [loadRequests]);

  const openReviewModal = (req: ErasureRequestDTO) => {
    setReviewTarget(req);
    setNextStatus(
      req.status === "pending"
        ? "under_review"
        : req.status === "under_review"
        ? "approved"
        : "completed"
    );
    setReviewNotes(req.reviewNotes || "");
  };

  const handleSubmitReview = async () => {
    if (!reviewTarget || submitting) return;
    setSubmitting(true);
    try {
      await db.reviewErasureRequest({
        requestId: reviewTarget.id,
        nextStatus,
        reviewNotes: reviewNotes.trim() || null,
      });
      toast.success(`Request updated to ${nextStatus}.`);
      setReviewTarget(null);
      await loadRequests();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to update erasure request.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h3 className="text-xl font-black tracking-tight flex items-center gap-2">
            <LuShieldCheck size={20} className="text-primary" />
            Privacy &amp; Erasure Requests
          </h3>
          <p className="text-sm text-muted">
            Review student data erasure/anonymization requests. Completing a request anonymizes personal contact fields,
            deletes Drive documents, and retains institutional placement/audit records.
          </p>
        </div>
        <SearchableSelect
          value={statusFilter}
          searchable={false}
          onChange={(val) => setStatusFilter(val as "" | ErasureStatus)}
          options={[
            { value: "", label: "All Statuses" },
            { value: "pending", label: "Pending" },
            { value: "under_review", label: "Under Review" },
            { value: "approved", label: "Approved" },
            { value: "completing", label: "Completing (External Ops)" },
            { value: "completed", label: "Completed" },
            { value: "rejected", label: "Rejected" },
          ]}
          className="w-52"
          triggerClassName="rounded-xl bg-background px-3 py-2 text-xs font-bold"
        />
      </div>

      {loading ? (
        <div className="bg-surface rounded-2xl border border-border-subtle p-6 text-sm text-muted">
          Loading erasure requests...
        </div>
      ) : requests.length === 0 ? (
        <div className="bg-surface rounded-2xl border border-dashed border-border-subtle p-10 text-center text-sm text-muted">
          No erasure requests match the selected filter.
        </div>
      ) : (
        <div className="space-y-3">
          {requests.map((req) => (
            <div
              key={req.id}
              className="bg-surface rounded-2xl border border-border-subtle p-5 flex flex-wrap items-center justify-between gap-4"
            >
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-bold text-sm">{req.studentName || req.userId}</span>
                  {req.registerNumber && (
                    <span className="text-xs text-muted">({req.registerNumber})</span>
                  )}
                  <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold uppercase bg-background border border-border-subtle">
                    {req.status.replace(/_/g, " ")}
                  </span>
                </div>
                <p className="text-xs text-muted flex items-center gap-1.5">
                  <LuClock size={12} />
                  Requested {new Date(req.requestedAt).toLocaleString()} • Scope: <code>{req.scope}</code>
                </p>
                {req.reason && <p className="text-xs text-muted">Reason: {req.reason}</p>}
                {req.reviewNotes && <p className="text-xs text-muted">Review Notes: {req.reviewNotes}</p>}
                {req.externalOps && req.externalOps.length > 0 && (
                  <div className="pt-1 space-y-1">
                    {req.externalOps.map((op) => (
                      <p key={op.id} className="text-[11px] text-muted">
                        <code>{op.operationType}</code>: <strong>{op.status}</strong> ({op.attempts}/{op.maxAttempts})
                        {op.lastError ? ` — ${op.lastError}` : ""}
                      </p>
                    ))}
                  </div>
                )}
              </div>

              <div className="flex items-center gap-2">
                {req.status === "completing" && (
                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        await db.retryErasureExternalOperations({ requestId: req.id });
                        toast.success("Retried external erasure operations.");
                        await loadRequests();
                      } catch (err) {
                        toast.error(err instanceof Error ? err.message : "Retry failed.");
                      }
                    }}
                    className="rounded-xl border border-amber-500/40 bg-amber-500/10 text-amber-700 px-3 py-2 text-xs font-bold cursor-pointer"
                  >
                    Retry External Ops
                  </button>
                )}
                {req.status !== "completed" && req.status !== "rejected" && req.status !== "completing" && (
                  <button
                    type="button"
                    onClick={() => openReviewModal(req)}
                    className="rounded-xl bg-primary text-white px-4 py-2 text-xs font-bold hover:bg-primary-dark transition-colors cursor-pointer"
                  >
                    Review
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {reviewTarget && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="review-erasure-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
        >
          <div className="bg-surface rounded-2xl border border-border-subtle max-w-md w-full p-6 space-y-4">
            <h4 id="review-erasure-title" className="font-display text-lg font-bold">
              Review Erasure Request
            </h4>
            <label className="block space-y-1 text-xs font-bold">
              <span className="text-muted uppercase tracking-wider block">Next Status</span>
              <SearchableSelect
                value={nextStatus}
                searchable={false}
                onChange={(val) => setNextStatus(val as Exclude<ErasureStatus, "pending">)}
                options={[
                  ...(reviewTarget.status === "pending" ? [{ value: "under_review", label: "Under Review" }] : []),
                  ...(reviewTarget.status === "pending" || reviewTarget.status === "under_review"
                    ? [{ value: "approved", label: "Approved" }]
                    : []),
                  ...(reviewTarget.status === "approved"
                    ? [{ value: "completed", label: "Completed (Execute Erasure)" }]
                    : []),
                  { value: "rejected", label: "Rejected" },
                ]}
                triggerClassName="rounded-xl bg-background px-3 py-2 text-sm"
              />
            </label>
            <label className="block space-y-1 text-xs font-bold">
              <span className="text-muted uppercase tracking-wider">Review Notes</span>
              <textarea
                rows={3}
                maxLength={1000}
                value={reviewNotes}
                onChange={(e) => setReviewNotes(e.target.value)}
                className="w-full rounded-xl border border-border-subtle bg-background px-3 py-2 text-sm"
                placeholder="Document review rationale..."
              />
            </label>
            <div className="flex justify-end gap-3">
              <button
                type="button"
                onClick={() => setReviewTarget(null)}
                className="rounded-xl border border-border-subtle px-4 py-2 text-xs font-bold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={handleSubmitReview}
                className="rounded-xl bg-primary text-white px-4 py-2 text-xs font-bold cursor-pointer disabled:opacity-60"
              >
                {submitting ? "Saving..." : "Save Decision"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
