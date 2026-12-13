"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { toast } from "sonner";
import { SearchableSelect } from "@/shared/components/ui/SearchableSelect";
import {
  LuCircleAlert,
  LuClock,
  LuDownload,
  LuExternalLink,
  LuFileText,
  LuShieldCheck,
  LuTrash2,
} from "react-icons/lu";
import { db } from "@/shared/api-client";
import type {
  ConsentPolicyType,
  ConsentStatusSummary,
  ErasureRequestDTO,
} from "../types";

export function StudentPrivacyControls() {
  const [consent, setConsent] = useState<ConsentStatusSummary | null>(null);
  const [erasureRequests, setErasureRequests] = useState<ErasureRequestDTO[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [erasureReason, setErasureReason] = useState("");
  const [erasureScope, setErasureScope] = useState<
    "personal_profile_and_documents" | "full_account_anonymization"
  >("personal_profile_and_documents");
  const [confirmErasureOpen, setConfirmErasureOpen] = useState(false);

  const loadComplianceState = useCallback(async () => {
    try {
      const [consentRes, erasureRes] = await Promise.all([
        db.getMyConsentStatus(),
        db.getMyErasureRequests(),
      ]);
      setConsent(consentRes);
      setErasureRequests(Array.isArray(erasureRes) ? erasureRes : []);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to load privacy and consent status.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadComplianceState();
  }, [loadComplianceState]);

  const handleRecordConsent = async (policyType: ConsentPolicyType, granted: boolean) => {
    setBusyAction(`consent:${policyType}`);
    try {
      await db.recordMyConsent({ policyType, granted });
      await loadComplianceState();
      toast.success(
        granted
          ? `Recorded acceptance for ${policyType.replace(/_/g, " ")}.`
          : `Updated preference for ${policyType.replace(/_/g, " ")}.`
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to update consent.");
    } finally {
      setBusyAction(null);
    }
  };

  const handleExportData = async () => {
    setBusyAction("export");
    try {
      const payload = await db.exportMyPersonalData();
      const json = JSON.stringify(payload, null, 2);
      const blob = new Blob([json], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const safeDate = new Date().toISOString().slice(0, 10);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = `placely-personal-data-${safeDate}.json`;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(url);
      toast.success("Your personal data export (JSON) has been downloaded.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to export personal data.");
    } finally {
      setBusyAction(null);
    }
  };

  const handleSubmitErasure = async () => {
    setBusyAction("erasure");
    try {
      await db.submitMyErasureRequest({
        reason: erasureReason.trim() || null,
        scope: erasureScope,
      });
      setErasureReason("");
      setConfirmErasureOpen(false);
      await loadComplianceState();
      toast.success("Erasure request submitted for staff review.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to submit erasure request.");
    } finally {
      setBusyAction(null);
    }
  };

  const activeErasure = erasureRequests.find((r) =>
    ["pending", "under_review", "approved", "completing"].includes(r.status)
  );

  return (
    <div className="space-y-6" id="privacy-lifecycle">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 className="text-[10px] font-black uppercase tracking-[0.25em] text-muted ml-2">
          Privacy, Consent &amp; Data Lifecycle
        </h3>
        <div className="flex items-center gap-4 text-xs font-bold">
          <Link href="/privacy" className="inline-flex items-center gap-1 text-primary hover:underline">
            Privacy Policy <LuExternalLink size={12} />
          </Link>
          <Link href="/terms" className="inline-flex items-center gap-1 text-primary hover:underline">
            Terms of Service <LuExternalLink size={12} />
          </Link>
        </div>
      </div>

      {loading ? (
        <div className="app-card p-6 text-sm text-muted">Loading privacy and consent controls...</div>
      ) : (
        <div className="space-y-6">
          {/* Consent Management */}
          <div className="app-card p-6 sm:p-8 space-y-5">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="space-y-1">
                <h4 className="font-display text-lg font-bold flex items-center gap-2">
                  <LuShieldCheck size={20} className="text-primary" />
                  Policy Acknowledgements &amp; Optional Consent
                </h4>
                <p className="text-sm text-muted">
                  Required notices govern core placement processing. Optional analytics consent is independent and never
                  blocks drive applications or offers.
                </p>
              </div>
              {consent?.requiresRenewal && (
                <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-amber-500/10 text-amber-600 text-xs font-bold">
                  <LuCircleAlert size={14} /> Action Required
                </span>
              )}
            </div>

            <div className="grid gap-3 sm:grid-cols-3">
              {(() => {
                const privacyRecord = consent?.records.find((r) => r.policyType === "privacy_notice" && r.granted && !r.revokedAt);
                const termsRecord = consent?.records.find((r) => r.policyType === "terms_of_service" && r.granted && !r.revokedAt);
                const analyticsRecord = consent?.records.find((r) => r.policyType === "optional_analytics");
                return (
                  <>
                    <div className="rounded-2xl border border-border-subtle p-4 space-y-3 bg-background/40">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-black uppercase tracking-wider">Privacy Notice</span>
                        <span className="text-[11px] font-bold text-muted">
                          v{consent?.currentVersions.privacy_notice ?? "—"}
                        </span>
                      </div>
                      <p className="text-xs text-muted">
                        Status:{" "}
                        <strong className={consent?.privacyAccepted ? "text-emerald-600" : "text-amber-600"}>
                          {consent?.privacyAccepted ? "Accepted" : "Pending Acknowledgement"}
                        </strong>
                        {consent?.privacyAccepted && privacyRecord?.acceptedAt && (
                          <span className="text-[11px] text-muted ml-1.5">
                            ({new Date(privacyRecord.acceptedAt).toLocaleDateString()})
                          </span>
                        )}
                      </p>
                      {!consent?.privacyAccepted && (
                        <button
                          type="button"
                          disabled={busyAction !== null}
                          onClick={() => handleRecordConsent("privacy_notice", true)}
                          className="w-full rounded-xl bg-primary text-white py-2 px-3 text-xs font-bold hover:bg-primary-dark transition-colors cursor-pointer disabled:opacity-60"
                        >
                          {busyAction === "consent:privacy_notice" ? "Recording..." : "Accept Privacy Policy"}
                        </button>
                      )}
                    </div>

                    <div className="rounded-2xl border border-border-subtle p-4 space-y-3 bg-background/40">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-black uppercase tracking-wider">Terms of Service</span>
                        <span className="text-[11px] font-bold text-muted">
                          v{consent?.currentVersions.terms_of_service ?? "—"}
                        </span>
                      </div>
                      <p className="text-xs text-muted">
                        Status:{" "}
                        <strong className={consent?.termsAccepted ? "text-emerald-600" : "text-amber-600"}>
                          {consent?.termsAccepted ? "Accepted" : "Pending Acknowledgement"}
                        </strong>
                        {consent?.termsAccepted && termsRecord?.acceptedAt && (
                          <span className="text-[11px] text-muted ml-1.5">
                            ({new Date(termsRecord.acceptedAt).toLocaleDateString()})
                          </span>
                        )}
                      </p>
                      {!consent?.termsAccepted && (
                        <button
                          type="button"
                          disabled={busyAction !== null}
                          onClick={() => handleRecordConsent("terms_of_service", true)}
                          className="w-full rounded-xl bg-primary text-white py-2 px-3 text-xs font-bold hover:bg-primary-dark transition-colors cursor-pointer disabled:opacity-60"
                        >
                          {busyAction === "consent:terms_of_service" ? "Recording..." : "Accept Terms"}
                        </button>
                      )}
                    </div>

                    <div className="rounded-2xl border border-border-subtle p-4 space-y-3 bg-background/40">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-black uppercase tracking-wider">Optional Analytics</span>
                        <span className="text-[11px] font-bold text-muted">
                          v{consent?.currentVersions.optional_analytics ?? "—"}
                        </span>
                      </div>
                      <p className="text-xs text-muted">
                        Status:{" "}
                        <strong>{consent?.optionalAnalyticsGranted ? "Opted In" : "Opted Out"}</strong>
                        {analyticsRecord && (
                          <span className="text-[11px] text-muted ml-1.5">
                            (
                            {analyticsRecord.revokedAt
                              ? `Revoked ${new Date(analyticsRecord.revokedAt).toLocaleDateString()}`
                              : `Accepted ${new Date(analyticsRecord.acceptedAt).toLocaleDateString()}`}
                            )
                          </span>
                        )}
                      </p>
                      <button
                        type="button"
                        disabled={busyAction !== null}
                        onClick={() =>
                          handleRecordConsent("optional_analytics", !consent?.optionalAnalyticsGranted)
                        }
                        className="w-full rounded-xl border border-border-subtle bg-surface py-2 px-3 text-xs font-bold hover:border-primary/40 transition-colors cursor-pointer disabled:opacity-60"
                      >
                        {busyAction === "consent:optional_analytics"
                          ? "Saving..."
                          : consent?.optionalAnalyticsGranted
                          ? "Withdraw Optional Consent"
                          : "Opt In (Optional)"}
                      </button>
                    </div>
                  </>
                );
              })()}
            </div>
          </div>

          {/* Personal Data Export */}
          <div className="app-card p-6 sm:p-8 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1 max-w-xl">
              <h4 className="font-display text-lg font-bold flex items-center gap-2">
                <LuFileText size={20} className="text-primary" />
                Export My Personal Data (JSON)
              </h4>
              <p className="text-sm text-muted">
                Downloads your account, academic profile, applications, offers, uploaded document metadata, consent
                history, and erasure requests. Excludes internal credentials, secrets, other students&apos; data, and
                private staff notes. For raw document binaries, download them from the Documents page.
              </p>
            </div>
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={handleExportData}
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-primary text-white px-5 py-3 text-xs font-black uppercase tracking-wider hover:bg-primary-dark transition-colors cursor-pointer shrink-0 disabled:opacity-60"
            >
              <LuDownload size={15} />
              {busyAction === "export" ? "Preparing Export..." : "Download JSON"}
            </button>
          </div>

          {/* Erasure / Anonymization Request */}
          <div className="app-card p-6 sm:p-8 space-y-5">
            <div className="space-y-1">
              <h4 className="font-display text-lg font-bold flex items-center gap-2">
                <LuTrash2 size={20} className="text-red-500" />
                Request Data Erasure or Anonymization
              </h4>
              <p className="text-sm text-muted">
                Upon staff approval and completion, personal contact details, links, projects, and uploaded documents are
                erased/anonymized and your account is deactivated. Essential institutional placement records (applications,
                offers, and audit logs) are retained per institutional policy.
              </p>
            </div>

            {activeErasure ? (
              <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 text-xs sm:text-sm space-y-1">
                <p className="font-bold flex items-center gap-2">
                  <LuClock size={15} />
                  Active Request Status: <span className="uppercase">{activeErasure.status.replace(/_/g, " ")}</span>
                </p>
                <p className="text-muted">
                  Submitted {new Date(activeErasure.requestedAt).toLocaleString()} • Scope:{" "}
                  <code>{activeErasure.scope}</code>
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="space-y-1 text-xs font-bold block">
                    <span className="text-muted uppercase tracking-wider block">Scope</span>
                    <SearchableSelect
                      value={erasureScope}
                      searchable={false}
                      onChange={(val) =>
                        setErasureScope(
                          val as "personal_profile_and_documents" | "full_account_anonymization"
                        )
                      }
                      options={[
                        { value: "personal_profile_and_documents", label: "Personal Profile & Documents" },
                        { value: "full_account_anonymization", label: "Full Account Anonymization" },
                      ]}
                      triggerClassName="bg-background rounded-xl py-2.5 px-3 text-sm font-medium"
                    />
                  </label>
                  <label className="space-y-1 text-xs font-bold">
                    <span className="text-muted uppercase tracking-wider">Reason (Optional)</span>
                    <input
                      type="text"
                      maxLength={500}
                      value={erasureReason}
                      onChange={(e) => setErasureReason(e.target.value)}
                      placeholder="e.g. Graduated / withdrawing from placement portal"
                      className="w-full rounded-xl border border-border-subtle bg-background px-3 py-2.5 text-sm font-medium"
                    />
                  </label>
                </div>
                <button
                  type="button"
                  disabled={busyAction !== null}
                  onClick={() => setConfirmErasureOpen(true)}
                  className="rounded-xl border border-red-500/30 bg-red-500/10 text-red-600 px-4 py-2.5 text-xs font-black uppercase tracking-wider hover:bg-red-500/20 transition-colors cursor-pointer disabled:opacity-60"
                >
                  Submit Erasure Request
                </button>
              </div>
            )}

            {erasureRequests.length > 0 && (
              <div className="space-y-2 pt-2">
                <p className="text-xs font-bold uppercase tracking-wider text-muted">Request History</p>
                <div className="divide-y divide-border-subtle rounded-xl border border-border-subtle bg-background/30">
                  {erasureRequests.map((req) => (
                    <div key={req.id} className="px-4 py-3 text-xs space-y-1">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-bold uppercase">{req.status.replace(/_/g, " ")}</span>
                        <span className="text-muted">{new Date(req.requestedAt).toLocaleString()}</span>
                      </div>
                      {req.reviewNotes && <p className="text-muted">Staff Note: {req.reviewNotes}</p>}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {confirmErasureOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="confirm-erasure-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
        >
          <div className="app-card max-w-md w-full p-6 space-y-4 bg-surface">
            <h4 id="confirm-erasure-title" className="font-display text-lg font-bold">
              Confirm Erasure Request
            </h4>
            <p className="text-sm text-muted">
              Your request will be queued for placement staff review. If approved and completed, personal profile data
              and uploaded documents will be removed/anonymized, and your account will be deactivated while retaining
              required institutional placement records.
            </p>
            <div className="flex justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => setConfirmErasureOpen(false)}
                className="rounded-xl border border-border-subtle px-4 py-2 text-xs font-bold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={busyAction !== null}
                onClick={handleSubmitErasure}
                className="rounded-xl bg-red-600 text-white px-4 py-2 text-xs font-bold cursor-pointer disabled:opacity-60"
              >
                {busyAction === "erasure" ? "Submitting..." : "Confirm Request"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
