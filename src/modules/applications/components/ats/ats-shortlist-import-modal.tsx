"use client";

import { useState, useMemo } from "react";
import * as XLSX from "xlsx";
import {
  LuX,
  LuUpload,
  LuFileSpreadsheet,
  LuCheck,
  LuCircleAlert,
  LuArrowRight,
  LuLoader,
} from "react-icons/lu";
import { toast } from "sonner";
import { apiCall } from "@/shared/api-client";
import { SearchableSelect } from "@/shared/components/ui/SearchableSelect";
import { resolveStagesForDrive, type Application, type Stage } from "../../types";
import type { AtsDrive } from "./ats-column";

interface AtsShortlistImportModalProps {
  drives: AtsDrive[];
  activeDriveId: string;
  applications: Application[];
  onSuccess: () => Promise<void> | void;
  onClose: () => void;
}

function detectRegNoColumn(headers: string[]): string {
  const normalized = headers.map((h) => ({ raw: h, key: h.toLowerCase().replace(/[^a-z0-9]/g, "") }));
  const preferred = [
    "registernumber",
    "regno",
    "registerno",
    "rollnumber",
    "rollno",
    "registrationnumber",
    "studentid",
  ];
  for (const target of preferred) {
    const found = normalized.find((h) => h.key === target);
    if (found) return found.raw;
  }
  const partial = normalized.find((h) => h.key.includes("reg") || h.key.includes("roll"));
  return partial?.raw || headers[0] || "";
}

export function AtsShortlistImportModal({
  drives,
  activeDriveId,
  applications,
  onSuccess,
  onClose,
}: AtsShortlistImportModalProps) {
  const initialDriveId = activeDriveId !== "All Drives" ? activeDriveId : drives[0]?.id || "";
  const [selectedDriveId, setSelectedDriveId] = useState<string>(initialDriveId);

  const selectedDrive = useMemo(
    () => drives.find((d) => d.id === selectedDriveId),
    [drives, selectedDriveId]
  );

  const driveStages: Stage[] = useMemo(() => {
    const resolved = resolveStagesForDrive(selectedDrive);
    return [...resolved, { id: "rejected", name: "Rejected", color: "bg-red-500", metaStage: "rejected" }];
  }, [selectedDrive]);

  const [targetStageId, setTargetStageId] = useState<string>(
    driveStages[1]?.id || driveStages[0]?.id || "shortlisted"
  );
  const [fileName, setFileName] = useState<string>("");
  const [headers, setHeaders] = useState<string[]>([]);
  const [rows, setRows] = useState<Record<string, unknown>[]>([]);
  const [regCol, setRegCol] = useState<string>("");
  const [rejectRemaining, setRejectRemaining] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const handleDriveChange = (newDriveId: string) => {
    setSelectedDriveId(newDriveId);
    const nextDrive = drives.find((d) => d.id === newDriveId);
    const nextStages = resolveStagesForDrive(nextDrive);
    setTargetStageId(nextStages[1]?.id || nextStages[0]?.id || "shortlisted");
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    try {
      const buffer = await file.arrayBuffer();
      const workbook = XLSX.read(buffer, { type: "array" });
      const firstSheet = workbook.Sheets[workbook.SheetNames[0]];
      const parsed = XLSX.utils.sheet_to_json<Record<string, unknown>>(firstSheet, { defval: "" });

      if (parsed.length === 0) {
        toast.error("The uploaded spreadsheet has no rows.");
        return;
      }

      const detectedHeaders = Object.keys(parsed[0]);
      setFileName(file.name);
      setHeaders(detectedHeaders);
      setRows(parsed);
      setRegCol(detectRegNoColumn(detectedHeaders));
    } catch (err) {
      console.error("Failed to parse shortlist spreadsheet:", err);
      toast.error("Could not read file. Please upload a valid .xlsx or .csv file.");
    }
  };

  const preview = useMemo(() => {
    if (!selectedDriveId || !regCol || rows.length === 0) {
      return { toAdvance: [] as Application[], alreadyInStage: [] as Application[], unmatched: [] as string[], remainingToReject: [] as Application[] };
    }

    const driveApps = applications.filter((a) => a.driveId === selectedDriveId);
    const appByReg = new Map<string, Application>();
    driveApps.forEach((a) => {
      if (a.regNo) appByReg.set(a.regNo.trim().toLowerCase(), a);
    });

    const seenRegs = new Set<string>();
    const toAdvance: Application[] = [];
    const alreadyInStage: Application[] = [];
    const unmatched: string[] = [];

    for (const row of rows) {
      const rawVal = String(row[regCol] ?? "").trim();
      if (!rawVal) continue;
      const key = rawVal.toLowerCase();
      if (seenRegs.has(key)) continue;
      seenRegs.add(key);

      const app = appByReg.get(key);
      if (!app) {
        unmatched.push(rawVal);
      } else if (app.stage === targetStageId) {
        alreadyInStage.push(app);
      } else {
        toAdvance.push(app);
      }
    }

    const remainingToReject = rejectRemaining
      ? driveApps.filter(
          (a) =>
            !seenRegs.has((a.regNo || "").trim().toLowerCase()) &&
            a.stage !== "rejected" &&
            a.stage !== targetStageId
        )
      : [];

    return { toAdvance, alreadyInStage, unmatched, remainingToReject };
  }, [selectedDriveId, regCol, rows, applications, targetStageId, rejectRemaining]);

  const handleConfirmImport = async () => {
    if (!selectedDriveId || !targetStageId) {
      toast.error("Please select a drive and target round.");
      return;
    }
    if (preview.toAdvance.length === 0 && preview.remainingToReject.length === 0) {
      toast.info("No candidate stage changes to apply.");
      return;
    }

    setSubmitting(true);
    try {
      if (preview.toAdvance.length > 0) {
        await apiCall("bulkTransitionApplications", {
          applicationIds: preview.toAdvance.map((a) => a.id),
          targetStageId,
          source: "bulk",
          remarks: `Shortlisted via Excel import (${fileName})`,
          force: true,
        });
      }

      if (preview.remainingToReject.length > 0) {
        await apiCall("bulkTransitionApplications", {
          applicationIds: preview.remainingToReject.map((a) => a.id),
          targetStageId: "rejected",
          source: "bulk",
          remarks: `Not shortlisted in Excel import (${fileName})`,
          force: true,
        });
      }

      toast.success(
        `Updated ${preview.toAdvance.length} shortlisted candidate(s)${
          preview.remainingToReject.length > 0
            ? ` and rejected ${preview.remainingToReject.length} remaining`
            : ""
        }.`
      );
      await onSuccess();
      onClose();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Failed to apply shortlist import";
      toast.error(msg);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 bg-black/50 backdrop-blur-sm z-50 flex items-center justify-center p-4">
      <div className="bg-surface border border-border-subtle rounded-3xl p-6 max-w-xl w-full shadow-2xl space-y-5 overflow-visible">
        <div className="flex justify-between items-center">
          <div className="flex items-center gap-2.5">
            <div className="h-9 w-9 rounded-xl bg-primary/10 text-primary flex items-center justify-center">
              <LuFileSpreadsheet size={18} />
            </div>
            <div>
              <h3 className="text-base font-black text-foreground">Import Shortlist Sheet</h3>
              <p className="text-[11px] text-muted font-medium">
                Advance candidates passed to the next round from an Excel/CSV sheet
              </p>
            </div>
          </div>
          <button onClick={onClose} className="text-muted hover:text-foreground">
            <LuX size={20} />
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="space-y-1">
            <label className="text-[11px] font-black uppercase tracking-wider text-muted">Drive</label>
            <SearchableSelect
              value={selectedDriveId}
              onChange={handleDriveChange}
              placeholder="Select Drive"
              options={drives
                .filter((d): d is AtsDrive & { id: string } => Boolean(d.id))
                .map((d) => ({
                  value: d.id,
                  label: `${d.companies?.name ? `${d.companies.name} - ` : ""}${d.role_title}`,
                }))}
            />
          </div>

          <div className="space-y-1">
            <label className="text-[11px] font-black uppercase tracking-wider text-muted">
              Move Passed Students To
            </label>
            <SearchableSelect
              value={targetStageId}
              onChange={setTargetStageId}
              placeholder="Select Target Round"
              options={driveStages.map((s) => ({
                value: s.id,
                label: s.name,
              }))}
            />
          </div>
        </div>

        <label className="flex flex-col items-center justify-center border-2 border-dashed border-border-subtle hover:border-primary/50 rounded-2xl p-5 bg-background/60 cursor-pointer transition-colors">
          <LuUpload size={22} className="text-primary mb-2" />
          <span className="text-xs font-bold text-foreground">
            {fileName || "Click to upload .xlsx or .csv shortlist"}
          </span>
          <span className="text-[11px] text-muted mt-0.5">
            Must contain a Register Number column (e.g. 722823924)
          </span>
          <input
            type="file"
            accept=".xlsx,.xls,.csv"
            onChange={handleFileChange}
            className="hidden"
          />
        </label>

        {headers.length > 0 && (
          <div className="space-y-3">
            <div className="space-y-1">
              <label className="text-[11px] font-black uppercase tracking-wider text-muted">
                Register Number Column
              </label>
              <SearchableSelect
                value={regCol}
                onChange={setRegCol}
                placeholder="Select Column"
                options={headers.map((h) => ({ value: h, label: h }))}
              />
            </div>

            <div className="grid grid-cols-3 gap-2.5">
              <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/20">
                <div className="flex items-center gap-1.5 text-emerald-600 text-[11px] font-black uppercase">
                  <LuCheck size={13} />
                  <span>Will Advance</span>
                </div>
                <p className="text-lg font-black text-foreground mt-0.5">{preview.toAdvance.length}</p>
              </div>
              <div className="p-3 rounded-xl bg-background border border-border-subtle">
                <div className="text-[11px] font-black uppercase text-muted">Already There</div>
                <p className="text-lg font-black text-foreground mt-0.5">{preview.alreadyInStage.length}</p>
              </div>
              <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/20">
                <div className="flex items-center gap-1.5 text-amber-600 text-[11px] font-black uppercase">
                  <LuCircleAlert size={13} />
                  <span>Not Matched</span>
                </div>
                <p className="text-lg font-black text-foreground mt-0.5">{preview.unmatched.length}</p>
              </div>
            </div>

            {preview.unmatched.length > 0 && (
              <div className="p-3 rounded-xl bg-amber-500/5 border border-amber-500/20 text-[11px] text-amber-700 max-h-24 overflow-y-auto">
                <span className="font-bold">Unmatched register numbers (didn&apos;t apply to this drive): </span>
                <span>{preview.unmatched.slice(0, 12).join(", ")}</span>
                {preview.unmatched.length > 12 && <span> (+{preview.unmatched.length - 12} more)</span>}
              </div>
            )}

            <label className="flex items-center gap-2.5 text-xs font-medium text-muted cursor-pointer select-none">
              <input
                type="checkbox"
                checked={rejectRemaining}
                onChange={(e) => setRejectRemaining(e.target.checked)}
                className="rounded border-border-subtle accent-primary"
              />
              <span>
                Mark other applicants in this drive not listed in the sheet as <strong>Rejected</strong>
              </span>
            </label>
          </div>
        )}

        <div className="flex justify-end gap-2 pt-2 border-t border-border-subtle">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl text-xs font-bold text-muted hover:text-foreground"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleConfirmImport}
            disabled={submitting || rows.length === 0}
            className="px-5 py-2.5 rounded-xl bg-primary text-primary-foreground text-xs font-black uppercase tracking-wider flex items-center gap-2 disabled:opacity-50"
          >
            {submitting ? <LuLoader size={14} className="animate-spin" /> : <LuArrowRight size={14} />}
            <span>{submitting ? "Updating..." : "Advance Shortlisted"}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
