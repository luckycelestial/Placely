import 'server-only';
import type { Prisma } from '@prisma/client';
import { prisma } from '@/infrastructure/database/prisma';
import { getSystemSettings } from '@/modules/administration/server';
import { getYearFromBatch, getBatchRangeFromYear, formatYearOfStudy, getBatchDetails } from '@/shared/utils/batch-utils';
import { findStudentDirectory } from '../repositories/student-repo';
import { getMissingProfileItems } from '../utils/profile-reminders';

export async function listStudentDirectory(limit: number) {
  return findStudentDirectory(limit);
}

function getOfferCompany(
  offers: Array<{ packageCtc: Prisma.Decimal | number; company: { name: string } | null }> | undefined
): { name: string; package_ctc: string } {
  if (!offers || offers.length === 0) return { name: 'N/A', package_ctc: '' };
  const firstOffer = offers[0];
  return {
    name: firstOffer.company?.name || 'N/A',
    package_ctc: firstOffer.packageCtc !== null && firstOffer.packageCtc !== undefined ? String(firstOffer.packageCtc) : '',
  };
}

export async function getStudents(options: {
  page?: number;
  pageSize?: number;
  dept?: string | string[];
  status?: string;
  minCgpa?: number;
  maxCgpa?: number;
  minLeetcode?: number;
  specialization?: string | string[];
  specializationMode?: 'any' | 'all';
  company?: string;
  interest?: string | string[];
  interestMode?: 'any' | 'all';
} = {}) {
  const {
    page = 1,
    pageSize = 10,
    status = 'All Statuses',
    minCgpa,
    maxCgpa,
    minLeetcode,
    company,
  } = options;

  const depts =
    typeof options.dept === 'string'
      ? options.dept === 'All Departments'
        ? []
        : options.dept.split(',').map((d) => d.trim()).filter(Boolean)
      : options.dept || [];

  const specs =
    typeof options.specialization === 'string'
      ? options.specialization === 'All Domains'
        ? []
        : options.specialization.split(',').map((s) => s.trim()).filter(Boolean)
      : options.specialization || [];

  const interests =
    typeof options.interest === 'string'
      ? options.interest === 'All Preferences'
        ? []
        : options.interest.split(',').map((i) => i.trim()).filter(Boolean)
      : options.interest || [];

  const where: Prisma.StudentWhereInput = {};

  if (depts.length > 0) {
    where.department = { in: depts };
  }

  if (status !== 'All Statuses') {
    const statusMap: Record<string, string> = {
      Placed: 'placed',
      Applied: 'applied',
      Unplaced: 'not_placed',
      'In-Process': 'applied',
    };
    const dbStatus = statusMap[status];
    if (dbStatus) {
      where.placementStatus = dbStatus;
    }
  }

  if (company && company !== 'All Companies') {
    const cos = await prisma.company.findMany({
      where: { name: { contains: company, mode: 'insensitive' } },
      select: { id: true },
    });
    const coIds = cos.map((c) => c.id);
    const offs = await prisma.offer.findMany({
      where: { companyId: { in: coIds } },
      select: { studentId: true },
    });
    const studentIds = offs.map((o) => o.studentId).filter((id): id is string => Boolean(id));
    where.id = { in: studentIds };
  }

  if ((minCgpa !== undefined && minCgpa > 0) || (maxCgpa !== undefined && maxCgpa < 10)) {
    where.cgpa = {};
    if (minCgpa !== undefined && minCgpa > 0) where.cgpa.gte = minCgpa;
    if (maxCgpa !== undefined && maxCgpa < 10) where.cgpa.lte = maxCgpa;
  }

  const profileSome: Prisma.StudentProfileWhereInput = {};
  let hasProfileFilter = false;

  if (minLeetcode !== undefined && minLeetcode > 0) {
    profileSome.leetcodeCount = { gte: minLeetcode };
    hasProfileFilter = true;
  }

  if (specs.length > 0) {
    const specMode = options.specializationMode || 'any';
    if (specMode === 'all') {
      profileSome.AND = specs.map((spec) => ({ specializations: { array_contains: [spec] } }));
    } else {
      profileSome.OR = specs.map((spec) => ({ specializations: { array_contains: [spec] } }));
    }
    hasProfileFilter = true;
  }

  if (interests.length > 0) {
    const interestMode = options.interestMode || 'any';
    if (interestMode === 'all') {
      profileSome.placementInterest =
        interests.length === 1 ? interests[0] : 'impossible_value_for_empty_results';
    } else {
      profileSome.placementInterest = { in: interests };
    }
    hasProfileFilter = true;
  }

  if (hasProfileFilter) {
    where.profiles = { some: profileSome };
  }

  const skip = (page - 1) * pageSize;

  const [rows, total] = await Promise.all([
    prisma.student.findMany({
      where,
      skip,
      take: pageSize,
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        name: true,
        registerNumber: true,
        department: true,
        section: true,
        year: true,
        placementStatus: true,
        cgpa: true,
        personalEmail: true,
        user: { select: { name: true, avatarUrl: true } },
        profiles: {
          select: {
            verificationStatus: true,
            leetcodeCount: true,
            specializations: true,
            placementInterest: true,
            resumeUrl: true,
            linkedinUrl: true,
            githubUrl: true,
          },
          take: 1,
        },
        documents: {
          where: { documentType: { equals: 'resume', mode: 'insensitive' } },
          select: { id: true },
          take: 1,
        },
        offers: {
          select: {
            packageCtc: true,
            company: { select: { name: true } },
          },
        },
      },
    }),
    prisma.student.count({ where }),
  ]);

  const settings = await getSystemSettings();
  const isCompleted = settings.isAcademicYearCompleted;

  const formatted = rows.map((s) => {
    const batchInfo = getBatchDetails(s.year, isCompleted);
    const prof = s.profiles[0];
    const offer = getOfferCompany(s.offers);
    return {
      id: s.id,
      name: s.name || s.user?.name || 'Unknown',
      regNo: s.registerNumber,
      avatar_url: s.user?.avatarUrl || undefined,
      dept: s.department,
      section: s.section || '',
      year: batchInfo.formatLabel,
      batchYear: batchInfo.batchRange,
      graduationYear: batchInfo.graduationYear,
      yearOfStudy: batchInfo.yearOfStudy,
      yearOfStudyLabel: batchInfo.yearOfStudyLabel,
      cgpa: s.cgpa !== null ? Number(s.cgpa) : 0,
      leetcode: prof?.leetcodeCount || 0,
      specializations: (prof?.specializations as string[]) || [],
      status:
        s.placementStatus === 'placed'
          ? 'Placed'
          : s.placementStatus === 'applied'
            ? 'Applied'
            : 'Unplaced',
      missing_fields: getMissingProfileItems(
        {
          cgpa: s.cgpa !== null ? Number(s.cgpa) : 0,
          has_resume: s.documents.length > 0,
          resume_url: prof?.resumeUrl,
          specializations: prof?.specializations,
          linkedin_url: prof?.linkedinUrl,
          github_url: prof?.githubUrl,
        },
        { includeProjects: false }
      ).map((item) => item.shortLabel),
      verification:
        prof?.verificationStatus === 'verified'
          ? 'Verified'
          : prof?.verificationStatus === 'pending'
            ? 'Pending'
            : 'Rejected',
      company: offer.name,
      package_ctc: offer.package_ctc,
      personal_email: s.personalEmail || '',
      eligible: true,
    };
  });

  return { data: formatted, total };
}

export function clearStudentsCache() {
  // Cache invalidation hook maintained for API compatibility
}

export async function getAllStudents(options?: {
  lightweight?: boolean;
  limit?: number;
  offset?: number;
  search?: string;
  year?: string;
}) {
  const isLightweight = !!options?.lightweight;
  const skip = options?.offset || 0;
  const take = Math.min(Math.max(1, options?.limit ?? 100), 500);

  const where: Prisma.StudentWhereInput = {};
  if (options?.year) {
    const yearNum = parseInt(options.year, 10);
    if (!isNaN(yearNum)) where.year = yearNum;
  }
  if (options?.search) {
    const q = options.search;
    where.OR = [
      { name: { contains: q, mode: 'insensitive' } },
      { registerNumber: { contains: q, mode: 'insensitive' } },
      { rollNumber: { contains: q, mode: 'insensitive' } },
    ];
  }

  const settings = await getSystemSettings();
  const isCompleted = settings.isAcademicYearCompleted;

  if (isLightweight) {
    const rows = await prisma.student.findMany({
      where,
      skip,
      take,
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        name: true,
        registerNumber: true,
        rollNumber: true,
        department: true,
        year: true,
        profiles: {
          select: { specializations: true, workModePreference: true },
          take: 1,
        },
      },
    });

    return rows.map((s) => {
      const yearNum = getYearFromBatch(s.year, isCompleted);
      const range = getBatchRangeFromYear(s.year);
      const prof = s.profiles[0];
      return {
        id: s.id,
        name: s.name || 'Unknown',
        regNo: s.registerNumber,
        rollNo: s.rollNumber,
        dept: s.department,
        year: `${range.startYear}-${range.endYear} (${formatYearOfStudy(yearNum)})`,
        specializations: (prof?.specializations as string[]) || [],
        placementGroup: prof?.workModePreference || '',
        cgpa: 0,
        leetcode: 0,
        status: 'Unplaced',
        missing_fields: [],
        verification: 'Verified',
        company: 'N/A',
        package_ctc: '',
      };
    });
  }

  const rows = await prisma.student.findMany({
    where,
    skip,
    take,
    orderBy: { createdAt: 'desc' },
    select: {
      id: true,
      name: true,
      registerNumber: true,
      rollNumber: true,
      gender: true,
      dateOfBirth: true,
      department: true,
      section: true,
      year: true,
      placementStatus: true,
      personalEmail: true,
      phone: true,
      address: true,
      city: true,
      state: true,
      pincode: true,
      cgpa: true,
      tenthScore: true,
      twelfthScore: true,
      diplomaScore: true,
      activeArrears: true,
      historyOfBacklogs: true,
      semesterCgpa: true,
      user: { select: { name: true, email: true, phone: true, avatarUrl: true } },
      profiles: {
        select: {
          verificationStatus: true,
          leetcodeCount: true,
          specializations: true,
          workModePreference: true,
          resumeUrl: true,
          linkedinUrl: true,
          githubUrl: true,
          portfolioUrl: true,
        },
        take: 1,
      },
      documents: {
        where: { documentType: { equals: 'resume', mode: 'insensitive' } },
        select: { id: true },
        take: 1,
      },
      offers: {
        select: {
          packageCtc: true,
          company: { select: { name: true } },
        },
      },
    },
  });

  return rows.map((s) => {
    const yearNum = getYearFromBatch(s.year, isCompleted);
    const range = getBatchRangeFromYear(s.year);
    const prof = s.profiles[0];
    const offer = getOfferCompany(s.offers);

    return {
      id: s.id,
      name: s.name || s.user?.name || 'Unknown',
      email: s.user?.email || 'N/A',
      personal_email: s.personalEmail || '',
      phone: s.phone || s.user?.phone || '',
      address: s.address || '',
      city: s.city || '',
      state: s.state || '',
      pincode: s.pincode || '',
      linkedin_url: prof?.linkedinUrl || '',
      github_url: prof?.githubUrl || '',
      portfolio_url: prof?.portfolioUrl || '',
      regNo: s.registerNumber,
      rollNo: s.rollNumber,
      avatar_url: s.user?.avatarUrl || undefined,
      gender: s.gender,
      dob: s.dateOfBirth ? s.dateOfBirth.toISOString().split('T')[0] : null,
      dept: s.department,
      section: s.section || '',
      year: `${range.startYear}-${range.endYear} (${formatYearOfStudy(yearNum)})`,
      cgpa: s.cgpa !== null ? Number(s.cgpa) : 0,
      tenth_score: s.tenthScore !== null ? Number(s.tenthScore) : 0,
      twelfth_score: s.twelfthScore !== null ? Number(s.twelfthScore) : 0,
      diploma_score: s.diplomaScore !== null ? Number(s.diplomaScore) : null,
      active_arrears: s.activeArrears || 0,
      history_of_backlogs: s.historyOfBacklogs || false,
      semester_cgpa: (s.semesterCgpa as Record<string, unknown>) || {},
      leetcode: prof?.leetcodeCount || 0,
      specializations: (prof?.specializations as string[]) || [],
      placementGroup: prof?.workModePreference || '',
      status:
        s.placementStatus === 'placed'
          ? 'Placed'
          : s.placementStatus === 'applied'
            ? 'Applied'
            : 'Unplaced',
      missing_fields: getMissingProfileItems(
        {
          cgpa: s.cgpa !== null ? Number(s.cgpa) : 0,
          semester_cgpa: (s.semesterCgpa as Record<string, unknown>) || {},
          has_resume: s.documents.length > 0,
          resume_url: prof?.resumeUrl,
          specializations: prof?.specializations,
          linkedin_url: prof?.linkedinUrl,
          github_url: prof?.githubUrl,
        },
        { includeProjects: false }
      ).map((item) => item.shortLabel),
      verification:
        prof?.verificationStatus === 'verified'
          ? 'Verified'
          : prof?.verificationStatus === 'pending'
            ? 'Pending'
            : 'Rejected',
      company: offer.name,
      package_ctc: offer.package_ctc,
    };
  });
}

export async function getStudentProfile(studentId: string) {
  if (!studentId || !studentId.trim()) return null;
  const s = await prisma.student.findUnique({
    where: { id: studentId },
    include: {
      user: { select: { id: true, name: true, email: true, phone: true, avatarUrl: true } },
      profiles: true,
      projects: { select: { id: true }, take: 1 },
      documents: {
        where: { documentType: { equals: 'resume', mode: 'insensitive' } },
        select: { id: true },
        take: 1,
      },
    },
  });
  if (!s) return null;

  return {
    id: s.id,
    user_id: s.userId,
    register_number: s.registerNumber,
    roll_number: s.rollNumber,
    name: s.name,
    department: s.department,
    year: s.year,
    section: s.section,
    gender: s.gender,
    date_of_birth: s.dateOfBirth ? s.dateOfBirth.toISOString().split('T')[0] : null,
    placement_status: s.placementStatus,
    college_email: s.collegeEmail,
    personal_email: s.personalEmail,
    phone: s.phone,
    address: s.address,
    permanent_address: s.permanentAddress,
    city: s.city,
    state: s.state,
    pincode: s.pincode,
    cgpa: s.cgpa !== null ? Number(s.cgpa) : null,
    tenth_score: s.tenthScore !== null ? Number(s.tenthScore) : null,
    twelfth_score: s.twelfthScore !== null ? Number(s.twelfthScore) : null,
    diploma_score: s.diplomaScore !== null ? Number(s.diplomaScore) : null,
    active_arrears: s.activeArrears,
    history_of_backlogs: s.historyOfBacklogs,
    semester_cgpa: s.semesterCgpa,
    has_resume: s.documents.length > 0,
    projects_count: s.projects.length,
    created_at: s.createdAt.toISOString(),
    updated_at: s.updatedAt.toISOString(),
    deleted_at: s.deletedAt ? s.deletedAt.toISOString() : null,
    users: s.user
      ? {
          id: s.user.id,
          name: s.user.name,
          email: s.user.email,
          phone: s.user.phone,
          avatar_url: s.user.avatarUrl,
        }
      : null,
    student_profiles: s.profiles.map((p) => ({
      id: p.id,
      student_id: p.studentId,
      resume_url: p.resumeUrl,
      linkedin_url: p.linkedinUrl,
      github_url: p.githubUrl,
      portfolio_url: p.portfolioUrl,
      verification_status: p.verificationStatus,
      leetcode_count: p.leetcodeCount,
      specializations: p.specializations,
      preferred_roles: p.preferredRoles,
      preferred_locations: p.preferredLocations,
      shift_preference: p.shiftPreference,
      travel_preference: p.travelPreference,
      placement_interest: p.placementInterest,
      work_mode_preference: p.workModePreference,
      leetcode_last_fetched: p.leetcodeLastFetched ? p.leetcodeLastFetched.toISOString() : null,
      notes: p.notes,
      created_at: p.createdAt.toISOString(),
      updated_at: p.updatedAt.toISOString(),
    })),
  };
}

export async function getFilteredStudentCount(filters: {
  minCgpa?: number;
  maxCgpa?: number;
  minLeetcode?: number;
  specialization?: string;
  dept?: string;
}) {
  const where: Prisma.StudentWhereInput = {};
  if (filters.dept && filters.dept !== 'All Departments') {
    where.department = filters.dept;
  }
  if ((filters.minCgpa !== undefined && filters.minCgpa > 0) || (filters.maxCgpa !== undefined && filters.maxCgpa < 10)) {
    where.cgpa = {};
    if (filters.minCgpa !== undefined && filters.minCgpa > 0) where.cgpa.gte = filters.minCgpa;
    if (filters.maxCgpa !== undefined && filters.maxCgpa < 10) where.cgpa.lte = filters.maxCgpa;
  }

  const profileSome: Prisma.StudentProfileWhereInput = {};
  let hasProfileFilter = false;
  if (filters.minLeetcode !== undefined && filters.minLeetcode > 0) {
    profileSome.leetcodeCount = { gte: filters.minLeetcode };
    hasProfileFilter = true;
  }
  if (filters.specialization && filters.specialization !== 'All Domains') {
    profileSome.specializations = { array_contains: [filters.specialization] };
    hasProfileFilter = true;
  }
  if (hasProfileFilter) {
    where.profiles = { some: profileSome };
  }

  return prisma.student.count({ where });
}
