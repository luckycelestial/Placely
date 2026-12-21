import "server-only";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/infrastructure/database/prisma";
import { getSystemSettings } from "@/modules/administration/server";
import { getYearFromBatch, getBatchRangeFromYear, formatYearOfStudy } from "@/shared/utils/batch-utils";
import { getMissingProfileItems } from "../utils/profile-reminders";
import { extractRequirementsFromJd, normalizeSkillName, scoreStudentAgainstJd } from "../utils/jd-matcher";
import type { AdminStudent, JdFilterInput, JdFilterResponse } from "../types";

function parseJsonStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.map((item) => String(item).trim()).filter(Boolean);
}

export async function matchStudentsByJd(input: JdFilterInput): Promise<JdFilterResponse> {
  const jdText = (input.jdText ?? "").trim();
  const extracted = extractRequirementsFromJd(jdText);

  const requiredSkills =
    input.skills && input.skills.length > 0
      ? Array.from(new Set(input.skills.map(normalizeSkillName).filter(Boolean)))
      : extracted.skills;

  const minCgpa = input.minCgpa ?? extracted.minCgpa;
  const maxArrears = input.maxArrears ?? extracted.maxArrears;
  const minMatchPercent = input.minMatchPercent ?? (requiredSkills.length > 0 ? 1 : 0);

  const where: Prisma.StudentWhereInput = { deletedAt: null };
  if (input.dept && input.dept !== "All Departments") {
    const depts = input.dept.split(",").map((d) => d.trim()).filter(Boolean);
    if (depts.length > 0) where.department = { in: depts };
  }
  if (input.status && input.status !== "All Statuses") {
    where.placementStatus = input.status.toLowerCase();
  }
  if (minCgpa !== undefined && minCgpa > 0) {
    where.cgpa = { gte: minCgpa };
  }
  if (maxArrears !== undefined && maxArrears >= 0) {
    where.activeArrears = { lte: maxArrears };
  }

  const [students, settings] = await Promise.all([
    prisma.student.findMany({
      where,
      include: {
        user: { select: { email: true, avatarUrl: true } },
        profiles: true,
        projects: {
          select: { title: true, description: true, skills: true },
        },
        offers: {
          where: { offerStatus: { in: ["accepted", "issued"] } },
          include: { company: { select: { name: true } } },
        },
      },
      orderBy: [{ cgpa: "desc" }, { name: "asc" }],
    }),
    getSystemSettings(),
  ]);

  const isCompleted = settings.isAcademicYearCompleted;

  const ranked: Array<{ student: AdminStudent; score: number }> = [];

  for (const s of students) {
    const profile = s.profiles[0] ?? null;
    const specializations = parseJsonStringArray(profile?.specializations);
    const preferredRoles = parseJsonStringArray(profile?.preferredRoles);
    const leetcodeCount = profile?.leetcodeCount ?? 0;

    const match = scoreStudentAgainstJd(
      {
        specializations,
        preferredRoles,
        leetcodeCount,
        projects: s.projects.map((p) => ({
          title: p.title,
          description: p.description,
          skills: parseJsonStringArray(p.skills),
        })),
      },
      requiredSkills
    );

    if (requiredSkills.length > 0 && match.matchPercent < minMatchPercent) {
      continue;
    }

    const firstOffer = s.offers[0];
    const range = getBatchRangeFromYear(s.year);
    const yearNum = getYearFromBatch(s.year, isCompleted);
    const missingFields = getMissingProfileItems({
      cgpa: s.cgpa !== null ? Number(s.cgpa) : null,
      resume_url: profile?.resumeUrl ?? null,
      specializations,
      linkedin_url: profile?.linkedinUrl ?? null,
      github_url: profile?.githubUrl ?? null,
      projects_count: s.projects.length,
    }).map((item) => item.label);

    const adminStudent: AdminStudent = {
      id: s.id,
      name: s.name || "Unknown Student",
      regNo: s.registerNumber,
      rollNo: s.rollNumber || undefined,
      gender: s.gender || undefined,
      dob: s.dateOfBirth ? s.dateOfBirth.toISOString().split("T")[0] : undefined,
      email: s.user?.email || s.collegeEmail || undefined,
      personal_email: s.personalEmail || undefined,
      phone: s.phone || undefined,
      address: s.address || undefined,
      city: s.city || undefined,
      state: s.state || undefined,
      pincode: s.pincode || undefined,
      linkedin_url: profile?.linkedinUrl || undefined,
      github_url: profile?.githubUrl || undefined,
      portfolio_url: profile?.portfolioUrl || undefined,
      tenth_score: s.tenthScore !== null ? Number(s.tenthScore) : undefined,
      twelfth_score: s.twelfthScore !== null ? Number(s.twelfthScore) : undefined,
      diploma_score: s.diplomaScore !== null ? Number(s.diplomaScore) : undefined,
      dept: s.department,
      section: s.section || undefined,
      year: `${range.startYear} - ${range.endYear} • ${formatYearOfStudy(yearNum)}`,
      cgpa: s.cgpa !== null ? Number(s.cgpa) : 0,
      backlog_count: s.activeArrears,
      active_arrears: s.activeArrears,
      history_of_arrears: s.historyOfBacklogs,
      leetcode: leetcodeCount,
      specializations,
      missing_fields: missingFields,
      verification: profile?.verificationStatus || "pending",
      resume_url: profile?.resumeUrl || undefined,
      avatar_url: s.user?.avatarUrl || undefined,
      status: s.placementStatus === "placed" ? "Placed" : "Unplaced",
      company: firstOffer?.company?.name || "N/A",
      package_ctc: firstOffer?.packageCtc !== undefined && firstOffer?.packageCtc !== null ? String(firstOffer.packageCtc) : "",
      eligible: s.activeArrears === 0,
      jdMatch: {
        matchPercent: match.matchPercent,
        matchedSkills: match.matchedSkills,
        missingSkills: match.missingSkills,
        matchedProjectCount: match.matchedProjectCount,
      },
    };

    ranked.push({ student: adminStudent, score: match.score });
  }

  ranked.sort((a, b) => {
    const pctDiff = (b.student.jdMatch?.matchPercent ?? 0) - (a.student.jdMatch?.matchPercent ?? 0);
    if (pctDiff !== 0) return pctDiff;
    if (b.score !== a.score) return b.score - a.score;
    return b.student.cgpa - a.student.cgpa;
  });

  return {
    students: ranked.map((r) => r.student),
    extractedSkills: requiredSkills,
    detectedMinCgpa: extracted.minCgpa,
    detectedMaxArrears: extracted.maxArrears,
  };
}
