"use client";

import { useState } from "react";
import { LuCheck, LuDownload, LuX } from "react-icons/lu";
import type { AdminStudent } from "../../types";

export interface ExportFieldOption {
  key: string;
  label: string;
  group: "Identity" | "Academic" | "Contact & Links" | "Placement & Technical";
  defaultSelected?: boolean;
  getValue: (student: AdminStudent) => string | number;
}

export const STUDENT_EXPORT_FIELDS: ExportFieldOption[] = [
  // Identity
  { key: "name", label: "Name", group: "Identity", defaultSelected: true, getValue: (s) => s.name || "" },
  { key: "regNo", label: "Register Number", group: "Identity", defaultSelected: true, getValue: (s) => s.regNo || "" },
  { key: "rollNo", label: "Roll Number", group: "Identity", defaultSelected: true, getValue: (s) => s.rollNo || "" },
  { key: "gender", label: "Gender", group: "Identity", getValue: (s) => s.gender || "" },
  { key: "dob", label: "Date of Birth", group: "Identity", getValue: (s) => s.dob || "" },

  // Academic
  { key: "dept", label: "Department", group: "Academic", defaultSelected: true, getValue: (s) => s.dept || "" },
  { key: "section", label: "Section", group: "Academic", defaultSelected: true, getValue: (s) => s.section || "" },
  { key: "year", label: "Batch / Year", group: "Academic", defaultSelected: true, getValue: (s) => s.year || "" },
  { key: "cgpa", label: "CGPA", group: "Academic", defaultSelected: true, getValue: (s) => s.cgpa ?? 0 },
  { key: "tenth_score", label: "10th Score (%)", group: "Academic", getValue: (s) => s.tenth_score ?? "" },
  { key: "twelfth_score", label: "12th Score (%)", group: "Academic", getValue: (s) => s.twelfth_score ?? "" },
  { key: "diploma_score", label: "Diploma Score (%)", group: "Academic", getValue: (s) => s.diploma_score ?? "" },
  { key: "active_arrears", label: "Active Arrears", group: "Academic", defaultSelected: true, getValue: (s) => s.active_arrears ?? 0 },
  { key: "history_of_arrears", label: "History of Arrears", group: "Academic", getValue: (s) => (s.history_of_arrears ? "Yes" : "No") },

  // Contact & Links
  { key: "email", label: "College Email", group: "Contact & Links", defaultSelected: true, getValue: (s) => s.email || "" },
  { key: "personal_email", label: "Personal Email", group: "Contact & Links", getValue: (s) => s.personal_email || "" },
  { key: "phone", label: "Phone", group: "Contact & Links", defaultSelected: true, getValue: (s) => s.phone || "" },
  { key: "address", label: "Address", group: "Contact & Links", getValue: (s) => s.address || "" },
  {
    key: "location",
    label: "City / State / Pincode",
    group: "Contact & Links",
    getValue: (s) => [s.city, s.state, s.pincode].filter(Boolean).join(", "),
  },
  { key: "linkedin_url", label: "LinkedIn URL", group: "Contact & Links", getValue: (s) => s.linkedin_url || "" },
  { key: "github_url", label: "GitHub URL", group: "Contact & Links", getValue: (s) => s.github_url || "" },
  { key: "portfolio_url", label: "Portfolio URL", group: "Contact & Links", getValue: (s) => s.portfolio_url || "" },
  { key: "resume_url", label: "Resume URL", group: "Contact & Links", getValue: (s) => s.resume_url || "" },

  // Placement & Technical
  { key: "leetcode", label: "LeetCode Solved", group: "Placement & Technical", defaultSelected: true, getValue: (s) => s.leetcode ?? 0 },
  { key: "specializations", label: "Skills / Specializations", group: "Placement & Technical", defaultSelected: true, getValue: (s) => (s.specializations || []).join(", ") },
  { key: "status", label: "Placement Status", group: "Placement & Technical", defaultSelected: true, getValue: (s) => s.status || "" },
  { key: "company", label: "Company", group: "Placement & Technical", defaultSelected: true, getValue: (s) => s.company || "" },
  { key: "package_ctc", label: "Package (CTC)", group: "Placement & Technical", defaultSelected: true, getValue: (s) => s.package_ctc ?? "" },
  { key: "verification", label: "Verification Status", group: "Placement & Technical", getValue: (s) => s.verification || "" },
];

const DEFAULT_KEYS = STUDENT_EXPORT_FIELDS.filter((f) => f.defaultSelected).map((f) => f.key);
const GROUPS: Array<ExportFieldOption["group"]> = [
  "Identity",
  "Academic",
  "Contact & Links",
  "Placement & Technical",
];

interface StudentExportModalProps {
  isOpen: boolean;
  format: "excel" | "pdf";
  hasJdMatch?: boolean;
  onConfirm: (selectedKeys: string[], format: "excel" | "pdf") => Promise<void>;
  onClose: () => void;
}

export function StudentExportModal({
  isOpen,
  format,
  hasJdMatch = false,
  onConfirm,
  onClose,
}: StudentExportModalProps) {
  const [selectedKeys, setSelectedKeys] = useState<string[]>(DEFAULT_KEYS);
  const [exporting, setExporting] = useState(false);

  if (!isOpen) return null;

  const toggleKey = (key: string) => {
    setSelectedKeys((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]
    );
  };

  const handleConfirm = async () => {
    if (selectedKeys.length === 0) return;
    setExporting(true);
    try {
      await onConfirm(selectedKeys, format);
      onClose();
    } finally {
      setExporting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="student-export-title"
    >
      <div className="w-full max-w-2xl rounded-3xl bg-surface border border-border-subtle shadow-2xl overflow-hidden max-h-[90dvh] flex flex-col">
        <div className="flex items-center justify-between px-6 py-4 border-b border-border-subtle">
          <div>
            <h2 id="student-export-title" className="text-lg font-black tracking-tight">
              Choose Columns to Export ({format.toUpperCase()})
            </h2>
            <p className="text-xs text-muted font-medium">
              Select the student details to include in your {format === "excel" ? "Excel spreadsheet" : "PDF report"}.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close export dialog"
            className="p-2 rounded-xl text-muted hover:text-foreground hover:bg-background cursor-pointer"
          >
            <LuX size={18} />
          </button>
        </div>

        <div className="px-6 py-3 border-b border-border-subtle bg-background/40 flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-bold text-muted">
            {selectedKeys.length} of {STUDENT_EXPORT_FIELDS.length} columns selected
            {hasJdMatch ? " (+ JD Match columns)" : ""}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setSelectedKeys(STUDENT_EXPORT_FIELDS.map((f) => f.key))}
              className="rounded-lg border border-border-subtle bg-surface px-2.5 py-1 text-[11px] font-bold hover:bg-background cursor-pointer"
            >
              Select All
            </button>
            <button
              type="button"
              onClick={() => setSelectedKeys(DEFAULT_KEYS)}
              className="rounded-lg border border-border-subtle bg-surface px-2.5 py-1 text-[11px] font-bold hover:bg-background cursor-pointer"
            >
              Defaults
            </button>
            <button
              type="button"
              onClick={() => setSelectedKeys([])}
              className="rounded-lg border border-border-subtle bg-surface px-2.5 py-1 text-[11px] font-bold text-muted hover:text-foreground cursor-pointer"
            >
              Clear
            </button>
          </div>
        </div>

        <div className="p-6 space-y-5 overflow-y-auto">
          {GROUPS.map((group) => {
            const fields = STUDENT_EXPORT_FIELDS.filter((f) => f.group === group);
            return (
              <div key={group} className="space-y-2">
                <h3 className="text-[11px] font-black uppercase tracking-widest text-muted">
                  {group}
                </h3>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {fields.map((field) => {
                    const checked = selectedKeys.includes(field.key);
                    return (
                      <button
                        key={field.key}
                        type="button"
                        onClick={() => toggleKey(field.key)}
                        className={`flex items-center gap-2 rounded-xl border px-3 py-2 text-left text-xs font-bold transition-colors cursor-pointer ${
                          checked
                            ? "border-primary/40 bg-primary/10 text-foreground"
                            : "border-border-subtle bg-background/60 text-muted hover:text-foreground"
                        }`}
                      >
                        <span
                          className={`h-4 w-4 rounded flex items-center justify-center border shrink-0 ${
                            checked
                              ? "bg-primary border-primary text-white"
                              : "border-border-subtle bg-surface"
                          }`}
                        >
                          {checked && <LuCheck size={11} />}
                        </span>
                        <span className="truncate">{field.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>

        <div className="px-6 py-4 border-t border-border-subtle flex items-center justify-end gap-2.5 bg-background/30">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-border-subtle bg-surface px-4 py-2.5 text-xs font-bold hover:bg-background cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={exporting || selectedKeys.length === 0}
            onClick={() => void handleConfirm()}
            className="inline-flex items-center gap-2 rounded-xl bg-primary px-5 py-2.5 text-xs font-black uppercase tracking-wider text-white shadow-tactile hover:bg-primary-dark disabled:opacity-50 cursor-pointer"
          >
            <LuDownload size={14} />
            {exporting ? "Exporting..." : `Export ${format.toUpperCase()}`}
          </button>
        </div>
      </div>
    </div>
  );
}
