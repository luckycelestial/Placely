export interface ProfileMissingItem {
  key: "resume" | "skills" | "linkedin" | "github" | "projects";
  label: string;
  shortLabel: string;
  href: string;
}

export interface ProfileReminderSource {
  cgpa?: number | null;
  semester_cgpa?: Record<string, unknown> | null;
  has_resume?: boolean;
  projects_count?: number;
  resume_url?: string | null;
  specializations?: unknown;
  linkedin_url?: string | null;
  github_url?: string | null;
}

export function hasProvidedUrl(url?: string | null): boolean {
  const trimmed = url?.trim() || "";
  return trimmed.length > 5 && !trimmed.includes("—");
}

export function getMissingProfileItems(
  source: ProfileReminderSource,
  options: { includeProjects?: boolean } = { includeProjects: true }
): ProfileMissingItem[] {
  const missing: ProfileMissingItem[] = [];

  const hasResume = Boolean(source.has_resume) || hasProvidedUrl(source.resume_url);
  if (!hasResume) {
    missing.push({
      key: "resume",
      label: "Upload your resume",
      shortLabel: "Resume",
      href: "/documents",
    });
  }

  const specs = Array.isArray(source.specializations)
    ? source.specializations.filter((item) => typeof item === "string" && item.trim().length > 0)
    : [];
  if (specs.length === 0) {
    missing.push({
      key: "skills",
      label: "Add your skills",
      shortLabel: "Skills",
      href: "/profile#preferences",
    });
  }

  if (!hasProvidedUrl(source.linkedin_url)) {
    missing.push({
      key: "linkedin",
      label: "Add your LinkedIn profile",
      shortLabel: "LinkedIn",
      href: "/profile#links",
    });
  }

  if (!hasProvidedUrl(source.github_url)) {
    missing.push({
      key: "github",
      label: "Add your GitHub profile",
      shortLabel: "GitHub",
      href: "/profile#links",
    });
  }

  if (options.includeProjects !== false && (source.projects_count ?? 0) === 0) {
    missing.push({
      key: "projects",
      label: "Add your projects",
      shortLabel: "Projects",
      href: "/progress?tab=projects",
    });
  }

  return missing;
}
