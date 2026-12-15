"use client";

import { useState } from "react";
import { LuFileSearch, LuPlus, LuSparkles, LuX } from "react-icons/lu";
import { SearchableSelect } from "@/shared/components/ui/SearchableSelect";
import { extractRequirementsFromJd, normalizeSkillName } from "../../utils/jd-matcher";
import type { JdFilterInput } from "../../types";

interface JdFilterModalProps {
  isOpen: boolean;
  isSubmitting: boolean;
  initialJdText?: string;
  onApply: (input: JdFilterInput) => Promise<void>;
  onClose: () => void;
}

const MATCH_THRESHOLD_OPTIONS = [
  { value: "1", label: "Any Skill Match (> 0%)" },
  { value: "50", label: "50%+ Skills Matched" },
  { value: "75", label: "75%+ Skills Matched" },
  { value: "100", label: "100% Exact Match" },
];

export function JdFilterModal({
  isOpen,
  isSubmitting,
  initialJdText = "",
  onApply,
  onClose,
}: JdFilterModalProps) {
  const [jdText, setJdText] = useState(initialJdText);
  const [skills, setSkills] = useState<string[]>(() =>
    initialJdText ? extractRequirementsFromJd(initialJdText).skills : []
  );
  const [customSkill, setCustomSkill] = useState("");
  const [minCgpa, setMinCgpa] = useState<string>("");
  const [onlyNoArrears, setOnlyNoArrears] = useState(false);
  const [minMatchPercent, setMinMatchPercent] = useState("1");

  if (!isOpen) return null;

  const handleJdChange = (nextText: string) => {
    setJdText(nextText);
    const extracted = extractRequirementsFromJd(nextText);
    setSkills(extracted.skills);
    if (extracted.minCgpa !== undefined) {
      setMinCgpa(String(extracted.minCgpa));
    }
    if (extracted.maxArrears === 0) {
      setOnlyNoArrears(true);
    }
  };

  const handleAddSkill = () => {
    const norm = normalizeSkillName(customSkill);
    if (!norm) return;
    if (!skills.some((s) => s.toLowerCase() === norm.toLowerCase())) {
      setSkills((prev) => [...prev, norm]);
    }
    setCustomSkill("");
  };

  const handleRemoveSkill = (skill: string) => {
    setSkills((prev) => prev.filter((s) => s !== skill));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsedCgpa = minCgpa.trim() ? Number.parseFloat(minCgpa) : undefined;
    await onApply({
      jdText: jdText.trim(),
      skills,
      minCgpa: parsedCgpa !== undefined && !Number.isNaN(parsedCgpa) ? parsedCgpa : undefined,
      maxArrears: onlyNoArrears ? 0 : undefined,
      minMatchPercent: Number.parseInt(minMatchPercent, 10) || 1,
    });
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="jd-filter-title"
    >
      <div className="w-full max-w-2xl rounded-3xl bg-surface border border-border-subtle shadow-2xl overflow-hidden max-h-[90dvh] flex flex-col">
        <div className="flex items-center justify-between px-6 py-4 border-b border-border-subtle">
          <div className="flex items-center gap-2.5">
            <div className="h-9 w-9 rounded-xl bg-primary/10 text-primary flex items-center justify-center">
              <LuFileSearch size={18} />
            </div>
            <div>
              <h2 id="jd-filter-title" className="text-lg font-black tracking-tight">
                JD Skill Filter
              </h2>
              <p className="text-xs text-muted font-medium">
                Paste a job description to rank students by profile &amp; project skills.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close JD filter"
            className="p-2 rounded-xl text-muted hover:text-foreground hover:bg-background transition-colors cursor-pointer"
          >
            <LuX size={18} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-5 overflow-y-auto">
          <div className="space-y-1.5">
            <label className="text-xs font-black uppercase tracking-wider text-muted">
              Job Description
            </label>
            <textarea
              value={jdText}
              onChange={(e) => handleJdChange(e.target.value)}
              rows={6}
              placeholder="Paste the JD here (e.g., Looking for a Full Stack Developer with React, Node.js, PostgreSQL, Docker. Minimum CGPA 7.5 with 0 active backlogs...)"
              className="w-full rounded-2xl border border-border-subtle bg-background px-4 py-3 text-sm text-foreground placeholder:text-muted/60 focus:outline-none focus:ring-2 focus:ring-primary/30 resize-y"
            />
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label className="text-xs font-black uppercase tracking-wider text-muted flex items-center gap-1.5">
                <LuSparkles size={13} className="text-primary" />
                Extracted Skills ({skills.length})
              </label>
              <div className="flex items-center gap-1.5">
                <input
                  type="text"
                  value={customSkill}
                  onChange={(e) => setCustomSkill(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      handleAddSkill();
                    }
                  }}
                  placeholder="Add skill..."
                  className="h-8 w-36 rounded-xl border border-border-subtle bg-background px-2.5 text-xs focus:outline-none focus:ring-2 focus:ring-primary/30"
                />
                <button
                  type="button"
                  onClick={handleAddSkill}
                  className="h-8 px-2.5 rounded-xl bg-background border border-border-subtle text-xs font-bold hover:border-primary/40 flex items-center gap-1 cursor-pointer"
                >
                  <LuPlus size={13} />
                  Add
                </button>
              </div>
            </div>

            {skills.length === 0 ? (
              <p className="text-xs text-muted bg-background/60 rounded-xl px-3 py-2.5 border border-border-subtle/60">
                Paste a JD above or add skills manually to filter students.
              </p>
            ) : (
              <div className="flex flex-wrap gap-1.5 bg-background/60 rounded-2xl p-3 border border-border-subtle/60">
                {skills.map((skill) => (
                  <span
                    key={skill}
                    className="inline-flex items-center gap-1 rounded-full bg-primary/10 border border-primary/20 px-2.5 py-1 text-xs font-bold text-primary"
                  >
                    {skill}
                    <button
                      type="button"
                      onClick={() => handleRemoveSkill(skill)}
                      aria-label={`Remove ${skill}`}
                      className="hover:text-foreground cursor-pointer"
                    >
                      <LuX size={12} />
                    </button>
                  </span>
                ))}
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="space-y-1">
              <label className="text-[11px] font-black uppercase tracking-wider text-muted">
                Min CGPA
              </label>
              <input
                type="number"
                step="0.1"
                min="0"
                max="10"
                value={minCgpa}
                onChange={(e) => setMinCgpa(e.target.value)}
                placeholder="Any"
                className="w-full h-10 rounded-xl border border-border-subtle bg-background px-3 text-sm font-medium focus:outline-none focus:ring-2 focus:ring-primary/30"
              />
            </div>

            <div className="space-y-1">
              <label className="text-[11px] font-black uppercase tracking-wider text-muted">
                Match Threshold
              </label>
              <SearchableSelect
                options={MATCH_THRESHOLD_OPTIONS}
                value={minMatchPercent}
                onChange={(val) => setMinMatchPercent(val)}
                searchable={false}
              />
            </div>

            <div className="flex items-end pb-1">
              <label className="flex items-center gap-2 text-xs font-bold text-foreground cursor-pointer select-none h-10 px-3 rounded-xl border border-border-subtle bg-background w-full">
                <input
                  type="checkbox"
                  checked={onlyNoArrears}
                  onChange={(e) => setOnlyNoArrears(e.target.checked)}
                  className="h-4 w-4 accent-primary rounded cursor-pointer"
                />
                <span>0 Active Arrears</span>
              </label>
            </div>
          </div>

          <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-border-subtle">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-border-subtle bg-background px-4 py-2.5 text-xs font-bold hover:bg-surface cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSubmitting || (skills.length === 0 && !jdText.trim())}
              className="rounded-xl bg-primary px-5 py-2.5 text-xs font-black uppercase tracking-wider text-white shadow-tactile hover:bg-primary-dark disabled:opacity-50 cursor-pointer"
            >
              {isSubmitting ? "Matching..." : "Find Matching Students"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
