"use client";

import React, { useMemo, useState } from "react";
import {
  LuCalendar,
  LuChevronLeft,
  LuChevronRight,
  LuX,
  LuShieldCheck,
  LuGithub,
  LuRefreshCw,
  LuSearch,
} from "react-icons/lu";
import { cn } from "@/shared/utils";
import { DateModalData } from "../../types";

export function Milestone({
  icon,
  label,
  date,
  completed = false,
  active = false,
}: {
  icon: React.ReactNode;
  label: string;
  date: string;
  completed?: boolean;
  active?: boolean;
}) {
  return (
    <div className="flex flex-col items-center text-center p-3 rounded-2xl bg-white/[0.02] border border-white/5 shrink-0 w-full min-w-[100px]">
      <div
        className={cn(
          "h-9 w-9 rounded-xl flex items-center justify-center border transition-all shadow-sm",
          completed
            ? "bg-primary border-primary text-white"
            : active
            ? "bg-primary/20 border-primary text-primary animate-pulse"
            : "bg-white/5 border-white/10 text-white/20"
        )}
      >
        {icon}
      </div>
      <p
        className={cn(
          "text-[10px] font-black tracking-tight mt-3 leading-none",
          completed || active ? "text-white" : "text-white/20"
        )}
      >
        {label}
      </p>
      <p className={cn("text-[9px] font-semibold mt-1", completed ? "text-primary-light" : "text-white/40")}>
        {date}
      </p>
    </div>
  );
}

interface DateSlotPickerModalProps {
  isOpen: boolean;
  onClose: () => void;
  dateModalData: DateModalData | null;
  calendarMonth: number;
  setCalendarMonth: React.Dispatch<React.SetStateAction<number>>;
  calendarYear: number;
  setCalendarYear: React.Dispatch<React.SetStateAction<number>>;
  tempSelectedDate: string;
  setTempSelectedDate: (date: string) => void;
  onConfirmDate: (date: string) => void;
}

export function DateSlotPickerModal({
  isOpen,
  onClose,
  dateModalData,
  calendarMonth,
  setCalendarMonth,
  calendarYear,
  setCalendarYear,
  tempSelectedDate,
  setTempSelectedDate,
  onConfirmDate,
}: DateSlotPickerModalProps) {
  const getDaysInMonth = (m: number, y: number) => new Date(y, m + 1, 0).getDate();
  const getFirstDayOfMonth = (m: number, y: number) => new Date(y, m, 1).getDay();
  const daysInMonth = getDaysInMonth(calendarMonth, calendarYear);
  const firstDayIndex = getFirstDayOfMonth(calendarMonth, calendarYear);

  const daysGrid: (number | null)[] = useMemo(() => {
    const grid: (number | null)[] = [];
    for (let i = 0; i < firstDayIndex; i++) {
      grid.push(null);
    }
    for (let d = 1; d <= daysInMonth; d++) {
      grid.push(d);
    }
    return grid;
  }, [firstDayIndex, daysInMonth]);

  if (!isOpen || !dateModalData) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="date-picker-title"
      className="fixed inset-0 bg-black/60 backdrop-blur-md z-[9999] flex items-center justify-center p-4 animate-in fade-in duration-300"
    >
      <div className="bg-surface border border-border-subtle rounded-3xl w-full max-w-md shadow-2xl overflow-hidden flex flex-col animate-in zoom-in-95 duration-300">
        <div className="px-6 py-4 border-b border-border-subtle bg-gradient-to-r from-primary/5 to-transparent flex items-center justify-between">
          <div className="flex items-center gap-2">
            <LuCalendar className="text-primary" size={20} />
            <div>
              <h3 id="date-picker-title" className="font-display text-sm font-black tracking-tight text-foreground">
                Choose Joining Date
              </h3>
              <p className="text-[10px] font-bold text-muted uppercase tracking-widest mt-0.5">
                Select your preferred date
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            aria-label="Close modal"
            className="w-8 h-8 rounded-xl flex items-center justify-center hover:bg-primary/10 transition-colors text-muted hover:text-foreground cursor-pointer"
          >
            <LuX size={16} />
          </button>
        </div>

        <div className="p-6 space-y-4">
          <p className="font-sans text-xs font-semibold text-muted leading-relaxed">
            Choose a custom start date that coordinates best with your timeline.
          </p>

          <div className="border border-border-subtle bg-background/50 rounded-2xl p-4">
            <div className="flex items-center justify-between mb-4">
              <button
                onClick={() => {
                  if (calendarMonth === 0) {
                    setCalendarMonth(11);
                    setCalendarYear((prev) => prev - 1);
                  } else {
                    setCalendarMonth((prev) => prev - 1);
                  }
                }}
                aria-label="Previous month"
                className="p-2 rounded-xl hover:bg-primary/10 text-muted hover:text-primary transition-colors cursor-pointer"
              >
                <LuChevronLeft size={16} />
              </button>
              <span className="font-display text-sm font-black text-foreground">
                {new Date(calendarYear, calendarMonth).toLocaleDateString("en-US", {
                  month: "long",
                  year: "numeric",
                })}
              </span>
              <button
                onClick={() => {
                  if (calendarMonth === 11) {
                    setCalendarMonth(0);
                    setCalendarYear((prev) => prev + 1);
                  } else {
                    setCalendarMonth((prev) => prev + 1);
                  }
                }}
                aria-label="Next month"
                className="p-2 rounded-xl hover:bg-primary/10 text-muted hover:text-primary transition-colors cursor-pointer"
              >
                <LuChevronRight size={16} />
              </button>
            </div>

            <div className="grid grid-cols-7 gap-1 text-center mb-2">
              {["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"].map((d) => (
                <span key={d} className="text-[10px] font-black text-muted/60 uppercase tracking-widest">
                  {d}
                </span>
              ))}
            </div>

            <div className="grid grid-cols-7 gap-1.5 text-center">
              {daysGrid.map((day, idx) => {
                if (day === null) {
                  return <div key={`empty-${idx}`} />;
                }

                const dateString = `${calendarYear}-${String(calendarMonth + 1).padStart(2, "0")}-${String(
                  day
                ).padStart(2, "0")}`;
                const isSelected = tempSelectedDate === dateString;

                return (
                  <button
                    key={dateString}
                    onClick={() => setTempSelectedDate(dateString)}
                    className={cn(
                      "h-9 w-9 rounded-full flex items-center justify-center text-xs font-bold transition-all mx-auto cursor-pointer",
                      isSelected
                        ? "bg-primary text-white shadow-tactile font-black scale-110"
                        : "hover:bg-primary/10 text-foreground hover:text-primary"
                    )}
                  >
                    {day}
                  </button>
                );
              })}
            </div>
          </div>

          {tempSelectedDate && (
            <div className="p-3 bg-primary/5 border border-primary/10 rounded-xl text-center text-xs font-bold text-primary">
              Selected Date:{" "}
              {new Date(tempSelectedDate).toLocaleDateString("en-US", {
                month: "long",
                day: "numeric",
                year: "numeric",
              })}
            </div>
          )}
        </div>

        <div className="p-6 border-t border-border-subtle bg-background/30 flex gap-3">
          <button
            onClick={onClose}
            className="flex-1 py-3 rounded-xl border border-border-subtle text-[10px] font-black uppercase tracking-widest hover:bg-background transition-all cursor-pointer"
          >
            Cancel
          </button>
          <button
            onClick={() => onConfirmDate(tempSelectedDate)}
            disabled={!tempSelectedDate}
            className="flex-1 btn-primary py-3 px-6 h-auto text-[10px] font-black uppercase tracking-widest flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
          >
            Confirm Date
          </button>
        </div>
      </div>
    </div>
  );
}

export interface GithubRepoOption {
  id: number;
  name: string;
  full_name: string;
  description: string | null;
  html_url: string;
  homepage: string | null;
  language: string | null;
  topics?: string[];
  fork: boolean;
  stargazers_count: number;
  updated_at: string;
}

interface ProjectFormModalProps {
  isOpen: boolean;
  onClose: () => void;
  editingProject: any;
  githubUsername: string | null;
  githubRepos: GithubRepoOption[];
  loadingGithubRepos: boolean;
  existingGithubUrls: Set<string>;
  onConnectGithub: () => void;
  onRefreshGithubRepos: () => void;
  onSelectRepo: (repo: GithubRepoOption) => void;
  projTitle: string;
  projDesc: string;
  projTech: string;
  projGithub: string;
  projLive: string;
  isSavingProject: boolean;
  onSaveProject: () => void;
}

export function ProjectFormModal({
  isOpen,
  onClose,
  editingProject,
  githubUsername,
  githubRepos,
  loadingGithubRepos,
  existingGithubUrls,
  onConnectGithub,
  onRefreshGithubRepos,
  onSelectRepo,
  projTitle,
  projDesc,
  projTech,
  projGithub,
  projLive,
  isSavingProject,
  onSaveProject,
}: ProjectFormModalProps) {
  const [repoSearch, setRepoSearch] = useState("");

  const availableRepos = useMemo(() => {
    const q = repoSearch.trim().toLowerCase();
    return githubRepos.filter((repo) => {
      const normalizedUrl = repo.html_url.toLowerCase().replace(/\/+$/, "");
      if (!editingProject && existingGithubUrls.has(normalizedUrl)) {
        return false;
      }
      if (!q) return true;
      return (
        repo.name.toLowerCase().includes(q) ||
        (repo.description || "").toLowerCase().includes(q) ||
        (repo.language || "").toLowerCase().includes(q)
      );
    });
  }, [githubRepos, existingGithubUrls, editingProject, repoSearch]);

  if (!isOpen) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="project-modal-title"
      className="fixed inset-0 bg-black/60 backdrop-blur-md z-[9999] flex items-center justify-center p-4 animate-in fade-in duration-300"
    >
      <div className="bg-surface border border-border-subtle rounded-3xl w-full max-w-lg shadow-2xl overflow-hidden flex flex-col animate-in zoom-in-95 duration-300">
        <div className="px-6 py-4 border-b border-border-subtle bg-gradient-to-r from-primary/5 to-transparent flex items-center justify-between">
          <h3 id="project-modal-title" className="font-display text-lg font-black tracking-tight text-foreground flex items-center gap-2">
            <LuGithub size={18} className="text-primary" />
            {editingProject ? "Sync GitHub Project" : "Import Project from GitHub"}
          </h3>
          <button
            onClick={onClose}
            aria-label="Close modal"
            className="w-8 h-8 rounded-xl flex items-center justify-center hover:bg-primary/10 transition-colors text-muted hover:text-foreground cursor-pointer"
          >
            <LuX size={16} />
          </button>
        </div>

        <div className="p-6 space-y-4 max-h-[70vh] overflow-y-auto">
          {!githubUsername ? (
            <div className="py-8 text-center space-y-4">
              <div className="h-14 w-14 rounded-2xl bg-primary/10 border border-primary/20 text-primary flex items-center justify-center mx-auto">
                <LuGithub size={28} />
              </div>
              <div className="space-y-1.5">
                <p className="font-display text-base font-bold text-foreground">
                  GitHub Account Required
                </p>
                <p className="text-xs text-muted max-w-sm mx-auto leading-relaxed">
                  Projects must be imported directly from your linked GitHub repositories. Manual project entry is disabled.
                </p>
              </div>
              <button
                type="button"
                onClick={onConnectGithub}
                className="btn-primary py-3 px-6 text-xs font-black uppercase tracking-widest rounded-xl inline-flex items-center gap-2 cursor-pointer"
              >
                <LuGithub size={16} />
                Connect GitHub Account
              </button>
            </div>
          ) : (
            <>
              <div className="flex items-center justify-between gap-3">
                <div className="text-xs font-bold text-muted">
                  Linked as <span className="text-foreground font-black">@{githubUsername}</span>
                </div>
                <button
                  type="button"
                  onClick={onRefreshGithubRepos}
                  disabled={loadingGithubRepos}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-border-subtle text-[10px] font-black uppercase tracking-widest text-muted hover:text-primary hover:border-primary/40 transition-colors cursor-pointer disabled:opacity-50"
                >
                  <LuRefreshCw size={12} className={loadingGithubRepos ? "animate-spin" : ""} />
                  Refresh Repos
                </button>
              </div>

              <div className="relative">
                <LuSearch className="absolute left-3.5 top-1/2 -translate-y-1/2 text-muted" size={14} />
                <input
                  type="text"
                  value={repoSearch}
                  onChange={(e) => setRepoSearch(e.target.value)}
                  placeholder="Search your GitHub repositories..."
                  className="w-full pl-9 pr-4 py-2.5 rounded-xl border border-border-subtle bg-background text-xs font-medium text-foreground focus:outline-none focus:border-primary"
                />
              </div>

              <div className="max-h-48 overflow-y-auto space-y-2 pr-1">
                {loadingGithubRepos ? (
                  <div className="py-6 text-center text-xs text-muted font-bold">
                    Loading repositories from GitHub...
                  </div>
                ) : availableRepos.length === 0 ? (
                  <div className="py-6 text-center text-xs text-muted">
                    No matching public repositories found on @{githubUsername}.
                  </div>
                ) : (
                  availableRepos.map((repo) => {
                    const selected = projGithub.toLowerCase().replace(/\/+$/, "") === repo.html_url.toLowerCase().replace(/\/+$/, "");
                    return (
                      <button
                        key={repo.id}
                        type="button"
                        onClick={() => onSelectRepo(repo)}
                        className={cn(
                          "w-full text-left p-3 rounded-xl border transition-all cursor-pointer",
                          selected
                            ? "border-primary bg-primary/5"
                            : "border-border-subtle bg-background hover:border-primary/40"
                        )}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-sm font-bold text-foreground truncate">{repo.name}</span>
                          {repo.language && (
                            <span className="text-[10px] font-black uppercase tracking-wider px-2 py-0.5 rounded-full bg-surface border border-border-subtle text-muted shrink-0">
                              {repo.language}
                            </span>
                          )}
                        </div>
                        {repo.description && (
                          <p className="text-xs text-muted mt-1 line-clamp-1">{repo.description}</p>
                        )}
                      </button>
                    );
                  })
                )}
              </div>

              {projGithub && (
                <div className="p-4 rounded-2xl border border-border-subtle bg-background/60 space-y-2 text-xs">
                  <div className="text-[10px] font-black uppercase tracking-widest text-primary">
                    Selected Repository Preview
                  </div>
                  <p className="font-bold text-foreground">{projTitle}</p>
                  <p className="text-muted line-clamp-2">{projDesc || "No description on GitHub."}</p>
                  {projTech && <p className="text-[11px] font-semibold text-foreground/80">Tech: {projTech}</p>}
                  <p className="text-[11px] text-muted truncate">Repo: {projGithub}</p>
                  {projLive && <p className="text-[11px] text-muted truncate">Live: {projLive}</p>}
                </div>
              )}
            </>
          )}
        </div>

        <div className="p-6 border-t border-border-subtle bg-background/30 flex gap-3">
          <button
            onClick={onClose}
            className="flex-1 py-3 rounded-xl border border-border-subtle text-[10px] font-black uppercase tracking-widest hover:bg-background transition-all cursor-pointer"
          >
            Cancel
          </button>
          {githubUsername && (
            <button
              onClick={onSaveProject}
              disabled={isSavingProject || !projGithub}
              className="flex-1 btn-primary py-3 px-6 h-auto text-[10px] font-black uppercase tracking-widest flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
            >
              {isSavingProject ? "Saving..." : editingProject ? "Update from GitHub" : "Import Project"}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

export function DeleteProjectConfirmModal({
  deletingProjectId,
  onClose,
  onConfirmDelete,
}: {
  deletingProjectId: string | null;
  onClose: () => void;
  onConfirmDelete: (id: string) => Promise<void>;
}) {
  if (!deletingProjectId) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="delete-proj-title"
      className="fixed inset-0 bg-black/60 backdrop-blur-md z-[9999] flex items-center justify-center p-4 animate-in fade-in duration-300"
    >
      <div className="bg-surface border border-border-subtle rounded-3xl w-full max-w-sm shadow-2xl p-6 space-y-6 animate-in zoom-in-95 duration-300">
        <div className="space-y-2 text-center">
          <h4 id="delete-proj-title" className="font-display text-lg font-black tracking-tight">
            Delete Project?
          </h4>
          <p className="text-sm font-semibold text-muted">
            Are you sure you want to permanently delete this project? This action cannot be undone.
          </p>
        </div>
        <div className="flex gap-3">
          <button
            onClick={onClose}
            className="flex-1 py-3 rounded-xl border border-border-subtle text-[10px] font-black uppercase tracking-widest hover:bg-background transition-all cursor-pointer"
          >
            Cancel
          </button>
          <button
            onClick={async () => {
              await onConfirmDelete(deletingProjectId);
              onClose();
            }}
            className="flex-1 bg-red-600 hover:bg-red-700 text-white py-3 rounded-xl text-[10px] font-black uppercase tracking-widest transition-all cursor-pointer"
          >
            Delete
          </button>
        </div>
      </div>
    </div>
  );
}

export function ConfirmOfferAcceptanceModal({
  offerToConfirm,
  onClose,
  onConfirmAccept,
}: {
  offerToConfirm: any | null;
  onClose: () => void;
  onConfirmAccept: (app: any) => Promise<void>;
}) {
  const [isSubmitting, setIsSubmitting] = useState(false);

  if (!offerToConfirm) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="offer-confirm-title"
      className="fixed inset-0 bg-black/60 backdrop-blur-md z-[9999] flex items-center justify-center p-4 animate-in fade-in duration-300"
    >
      <div className="bg-surface border border-border-subtle rounded-3xl w-full max-w-md shadow-2xl p-8 space-y-6 animate-in zoom-in-95 duration-300">
        <div className="h-14 w-14 rounded-2xl bg-amber-500/10 text-amber-500 border border-amber-500/20 flex items-center justify-center mx-auto">
          <LuShieldCheck size={28} />
        </div>
        <div className="space-y-2 text-center">
          <h4 id="offer-confirm-title" className="font-display text-xl font-black tracking-tight text-foreground">
            Confirm Offer Acceptance
          </h4>
          <p className="text-xs font-semibold text-muted leading-relaxed">
            Accepting this offer from{" "}
            <span className="font-bold text-foreground">{offerToConfirm.company}</span> (
            {offerToConfirm.ctc}) will activate your{" "}
            <span className="font-bold text-amber-500">Placement Lock</span> and finalize your placement choice.
          </p>
        </div>
        <div className="flex items-center gap-3 pt-2">
          <button
            type="button"
            disabled={isSubmitting}
            onClick={onClose}
            className="flex-1 py-3.5 rounded-xl border border-border-subtle text-[10px] font-black uppercase tracking-widest text-muted hover:bg-background transition-colors cursor-pointer disabled:opacity-60"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={isSubmitting}
            onClick={async () => {
              if (isSubmitting) return;
              setIsSubmitting(true);
              try {
                await onConfirmAccept(offerToConfirm);
                onClose();
              } finally {
                setIsSubmitting(false);
              }
            }}
            className="flex-1 py-3.5 rounded-xl bg-primary text-white text-[10px] font-black uppercase tracking-widest shadow-lg shadow-primary/20 hover:bg-primary-dark transition-colors cursor-pointer disabled:opacity-60"
          >
            {isSubmitting ? "Accepting..." : "Confirm & Accept"}
          </button>
        </div>
      </div>
    </div>
  );
}
