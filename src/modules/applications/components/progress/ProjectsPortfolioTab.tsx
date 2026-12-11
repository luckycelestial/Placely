"use client";

import React, { useEffect, useState } from "react";
import {
  LuFolder,
  LuPlus,
  LuPencil,
  LuTrash2,
  LuGithub,
  LuExternalLink,
  LuX,
  LuStar,
  LuGitFork,
  LuCalendar,
} from "react-icons/lu";

interface ProjectsPortfolioTabProps {
  projects: any[];
  onOpenProjectModal: (proj?: any) => void;
  onSetDeletingProjectId: (id: string) => void;
}

interface GithubRepoLiveDetails {
  stargazers_count?: number;
  forks_count?: number;
  open_issues_count?: number;
  language?: string | null;
  topics?: string[];
  pushed_at?: string;
  license?: { spdx_id?: string | null } | null;
}

function extractGithubRepoSlug(url?: string | null): string | null {
  if (!url) return null;
  const match = url.trim().match(/^https?:\/\/(?:www\.)?github\.com\/([^/]+\/[^/]+?)(?:\.git)?\/?$/i);
  return match ? match[1] : null;
}

function getTechList(proj: any): string[] {
  if (Array.isArray(proj?.skills)) {
    return proj.skills.filter((s: unknown): s is string => typeof s === "string" && s.trim().length > 0);
  }
  if (typeof proj?.technologies === "string" && proj.technologies.trim()) {
    return proj.technologies.split(",").map((s: string) => s.trim()).filter(Boolean);
  }
  return [];
}

export function ProjectsPortfolioTab({
  projects,
  onOpenProjectModal,
  onSetDeletingProjectId,
}: ProjectsPortfolioTabProps) {
  const [selectedProject, setSelectedProject] = useState<any | null>(null);
  const [repoDetails, setRepoDetails] = useState<GithubRepoLiveDetails | null>(null);
  const [loadingDetails, setLoadingDetails] = useState(false);

  useEffect(() => {
    const slug = extractGithubRepoSlug(selectedProject?.github_url);
    if (!selectedProject || !slug) {
      setRepoDetails(null);
      return;
    }

    let cancelled = false;
    setLoadingDetails(true);
    fetch(`https://api.github.com/repos/${slug}`, {
      headers: { Accept: "application/vnd.github+json" },
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!cancelled) setRepoDetails(data);
      })
      .catch(() => {
        if (!cancelled) setRepoDetails(null);
      })
      .finally(() => {
        if (!cancelled) setLoadingDetails(false);
      });

    return () => {
      cancelled = true;
    };
  }, [selectedProject]);

  return (
    <div className="space-y-8">
      <div className="flex items-center justify-between">
        <div>
          <h3 className="font-display text-3xl font-black tracking-tight">
            Project <span className="text-primary">Showcase.</span>
          </h3>
          <p className="text-sm font-medium text-muted mt-1">
            Manage, CRUD, and showcase your developer projects here.
          </p>
        </div>
        <button
          onClick={() => onOpenProjectModal()}
          className="btn-primary py-3 px-6 text-xs font-black uppercase tracking-widest rounded-xl flex items-center gap-2 cursor-pointer"
        >
          <LuPlus size={16} />
          Add Project
        </button>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        {projects.map((proj) => {
          const techs = getTechList(proj);
          return (
            <div
              key={proj.id}
              onClick={() => setSelectedProject(proj)}
              className="app-card p-6 flex flex-col justify-between relative group border hover:border-primary/30 cursor-pointer transition-all"
            >
              <div className="space-y-4">
                <div className="flex items-start justify-between gap-4">
                  <h4 className="font-display text-xl font-bold tracking-tight text-foreground truncate max-w-[80%] group-hover:text-primary transition-colors">
                    {proj.title}
                  </h4>
                  <div className="flex gap-2 shrink-0" onClick={(e) => e.stopPropagation()}>
                    <button
                      onClick={() => onOpenProjectModal(proj)}
                      className="p-2 rounded-lg hover:bg-primary/10 text-muted hover:text-primary transition-colors cursor-pointer"
                      title="Sync / Edit Project"
                    >
                      <LuPencil size={14} />
                    </button>
                    <button
                      onClick={() => onSetDeletingProjectId(proj.id)}
                      className="p-2 rounded-lg hover:bg-red-500/10 text-muted hover:text-red-500 transition-colors cursor-pointer"
                      title="Delete Project"
                    >
                      <LuTrash2 size={14} />
                    </button>
                  </div>
                </div>

                <p className="text-sm text-muted font-medium line-clamp-3 leading-relaxed">
                  {proj.description || "No description provided."}
                </p>

                {techs.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 pt-2">
                    {techs.map((tech, index) => (
                      <span
                        key={index}
                        className="px-2 py-0.5 rounded bg-primary/5 text-primary text-[9px] font-black uppercase tracking-wider"
                      >
                        {tech}
                      </span>
                    ))}
                  </div>
                )}
              </div>

              <div className="flex items-center justify-between gap-4 pt-6 mt-6 border-t border-border-subtle/50" onClick={(e) => e.stopPropagation()}>
                <div className="flex gap-4">
                  {proj.github_url && (
                    <a
                      href={
                        proj.github_url.startsWith("http")
                          ? proj.github_url
                          : `https://${proj.github_url}`
                      }
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-xs font-bold text-muted hover:text-foreground flex items-center gap-1.5 transition-colors"
                    >
                      <LuGithub size={14} />
                      Code Repository
                    </a>
                  )}
                  {proj.live_url && (
                    <a
                      href={
                        proj.live_url.startsWith("http") ? proj.live_url : `https://${proj.live_url}`
                      }
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-xs font-bold text-primary hover:text-primary-dark flex items-center gap-1.5 transition-colors"
                    >
                      <LuExternalLink size={14} />
                      Live Demo
                    </a>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedProject(proj)}
                  className="text-[10px] font-black uppercase tracking-widest text-primary hover:underline cursor-pointer"
                >
                  Details
                </button>
              </div>
            </div>
          );
        })}

        {projects.length === 0 && (
          <div className="col-span-2 py-24 text-center app-card">
            <div className="h-16 w-16 rounded-2xl bg-primary/5 flex items-center justify-center text-primary mx-auto mb-6">
              <LuFolder size={28} />
            </div>
            <h3 className="font-display text-2xl font-black tracking-tight text-foreground">
              No Projects Found
            </h3>
            <p className="text-muted mt-2 font-medium text-base">
              You haven&apos;t added any projects to your portfolio yet.
            </p>
          </div>
        )}
      </div>

      {/* Detailed Project Modal */}
      {selectedProject && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 bg-black/60 backdrop-blur-md z-[9999] flex items-center justify-center p-4 animate-in fade-in duration-200"
          onClick={() => setSelectedProject(null)}
        >
          <div
            className="bg-surface border border-border-subtle rounded-3xl w-full max-w-2xl shadow-2xl overflow-hidden flex flex-col animate-in zoom-in-95 duration-200"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-6 py-5 border-b border-border-subtle bg-gradient-to-r from-primary/5 to-transparent flex items-start justify-between gap-4">
              <div>
                <div className="flex items-center gap-2 text-[10px] font-black uppercase tracking-widest text-primary mb-1">
                  <LuGithub size={12} />
                  GitHub Project Details
                </div>
                <h3 className="font-display text-2xl font-black tracking-tight text-foreground">
                  {selectedProject.title}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setSelectedProject(null)}
                aria-label="Close project details"
                className="w-8 h-8 rounded-xl flex items-center justify-center hover:bg-primary/10 transition-colors text-muted hover:text-foreground cursor-pointer"
              >
                <LuX size={16} />
              </button>
            </div>

            <div className="p-6 space-y-6 max-h-[75vh] overflow-y-auto">
              <div className="space-y-2">
                <p className="text-[10px] font-black uppercase tracking-widest text-muted">Overview</p>
                <p className="text-sm text-foreground/90 leading-relaxed whitespace-pre-wrap">
                  {selectedProject.description || "No description provided on GitHub."}
                </p>
              </div>

              {(getTechList(selectedProject).length > 0 || (repoDetails?.topics && repoDetails.topics.length > 0) || repoDetails?.language) && (
                <div className="space-y-2">
                  <p className="text-[10px] font-black uppercase tracking-widest text-muted">Tech Stack & Topics</p>
                  <div className="flex flex-wrap gap-2">
                    {Array.from(
                      new Set([
                        ...getTechList(selectedProject),
                        ...(repoDetails?.language ? [repoDetails.language] : []),
                        ...(repoDetails?.topics || []),
                      ])
                    ).map((tech, idx) => (
                      <span
                        key={idx}
                        className="px-3 py-1 rounded-full bg-primary/10 text-primary text-[10px] font-black uppercase tracking-wider"
                      >
                        {tech}
                      </span>
                    ))}
                  </div>
                </div>
              )}

              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                <div className="p-3.5 rounded-2xl bg-background border border-border-subtle">
                  <p className="text-[10px] font-black uppercase tracking-widest text-muted flex items-center gap-1.5">
                    <LuStar size={12} className="text-amber-500" /> Stars
                  </p>
                  <p className="text-lg font-black text-foreground mt-1">
                    {loadingDetails ? "..." : repoDetails?.stargazers_count ?? "—"}
                  </p>
                </div>
                <div className="p-3.5 rounded-2xl bg-background border border-border-subtle">
                  <p className="text-[10px] font-black uppercase tracking-widest text-muted flex items-center gap-1.5">
                    <LuGitFork size={12} className="text-primary" /> Forks
                  </p>
                  <p className="text-lg font-black text-foreground mt-1">
                    {loadingDetails ? "..." : repoDetails?.forks_count ?? "—"}
                  </p>
                </div>
                <div className="p-3.5 rounded-2xl bg-background border border-border-subtle col-span-2 sm:col-span-1">
                  <p className="text-[10px] font-black uppercase tracking-widest text-muted flex items-center gap-1.5">
                    <LuCalendar size={12} /> Last Push
                  </p>
                  <p className="text-xs font-bold text-foreground mt-1.5">
                    {loadingDetails
                      ? "..."
                      : repoDetails?.pushed_at
                      ? new Date(repoDetails.pushed_at).toLocaleDateString()
                      : selectedProject.updated_at
                      ? new Date(selectedProject.updated_at).toLocaleDateString()
                      : "—"}
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap gap-3 pt-2">
                {selectedProject.github_url && (
                  <a
                    href={selectedProject.github_url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="btn-primary py-3 px-5 text-xs font-black uppercase tracking-widest rounded-xl inline-flex items-center gap-2"
                  >
                    <LuGithub size={15} />
                    Open on GitHub
                  </a>
                )}
                {selectedProject.live_url && (
                  <a
                    href={
                      selectedProject.live_url.startsWith("http")
                        ? selectedProject.live_url
                        : `https://${selectedProject.live_url}`
                    }
                    target="_blank"
                    rel="noopener noreferrer"
                    className="py-3 px-5 rounded-xl border border-border-subtle text-xs font-black uppercase tracking-widest text-foreground hover:border-primary hover:text-primary inline-flex items-center gap-2 transition-colors"
                  >
                    <LuExternalLink size={15} />
                    Live Demo
                  </a>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
