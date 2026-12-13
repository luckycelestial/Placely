import 'server-only';
import { prisma } from '@/infrastructure/database/prisma';

export async function findDashboardCountsAndOffers() {
  const [studentsCount, companiesCount, drivesCount, offersTotalCount, placedCount, offersRows] =
    await Promise.all([
      prisma.student.count({ where: { deletedAt: null } }),
      prisma.company.count({ where: { deletedAt: null } }),
      prisma.jobDrive.count({ where: { deletedAt: null } }),
      prisma.offer.count({ where: { deletedAt: null, offerStatus: { not: 'revoked' } } }),
      prisma.student.count({ where: { deletedAt: null, placementStatus: 'placed' } }),
      prisma.offer.findMany({
        where: { deletedAt: null, offerStatus: { not: 'revoked' } },
        select: { packageCtc: true },
        orderBy: { createdAt: 'desc' },
        take: 5000,
      }),
    ]);

  return {
    students: { count: studentsCount },
    companies: { count: companiesCount },
    drives: { count: drivesCount },
    offersCount: { count: offersTotalCount },
    placedStudents: { count: placedCount },
    offersData: {
      data: offersRows.map((o) => ({ package_ctc: Number(o.packageCtc) })),
    },
  };
}

export async function findStudentDashboardAppsAndOffers(studentId: string) {
  const [apps, offersCount] = await Promise.all([
    prisma.application.findMany({
      where: { studentId, deletedAt: null },
      select: { id: true, status: true },
    }),
    prisma.offer.count({ where: { studentId, deletedAt: null, offerStatus: { not: 'revoked' } } }),
  ]);

  return [
    { data: apps, count: apps.length },
    { count: offersCount },
  ] as const;
}

export async function findApplicationStatuses(driveId?: string) {
  return prisma.application.findMany({
    where: {
      deletedAt: null,
      ...(driveId && driveId !== 'All' ? { driveId } : {}),
    },
    select: { status: true },
    orderBy: { appliedAt: 'desc' },
    take: 5000,
  });
}

export async function findReportFunnelAndOffers() {
  const [
    totalStudents,
    placedStudents,
    offersRows,
    appliedCount,
    shortlistedCount,
    interviewedCount,
    offeredCount,
  ] = await Promise.all([
    prisma.student.count({ where: { deletedAt: null } }),
    prisma.student.count({ where: { deletedAt: null, placementStatus: 'placed' } }),
    prisma.offer.findMany({
      where: { deletedAt: null, offerStatus: { not: 'revoked' } },
      select: { packageCtc: true },
    }),
    prisma.application.count({ where: { deletedAt: null } }),
    prisma.application.count({
      where: {
        deletedAt: null,
        status: {
          in: [
            'Shortlisted',
            'In Review',
            'Selected',
            'Offered',
            'Accepted',
            'Joined',
            'shortlisted',
            'interviewing',
            'in_progress',
            'offered',
          ],
        },
      },
    }),
    prisma.application.count({
      where: {
        deletedAt: null,
        status: {
          in: ['In Review', 'Selected', 'Offered', 'Accepted', 'Joined', 'interviewing', 'in_progress', 'offered'],
        },
      },
    }),
    prisma.application.count({
      where: {
        deletedAt: null,
        status: { in: ['Offered', 'Accepted', 'Joined', 'offered'] },
      },
    }),
  ]);

  return {
    students: { count: totalStudents },
    placed: { count: placedStudents },
    offers: { data: offersRows.map((o) => ({ package_ctc: Number(o.packageCtc) })) },
    eligibleCount: { count: totalStudents },
    appliedCount: { count: appliedCount },
    shortlistedCount: { count: shortlistedCount },
    interviewedCount: { count: interviewedCount },
    offeredCount: { count: offeredCount },
  };
}

export async function findOfferTrendRows() {
  const rows = await prisma.offer.findMany({
    where: { deletedAt: null, offerStatus: { not: 'revoked' } },
    select: { createdAt: true, packageCtc: true },
  });
  return rows.map((o) => ({
    created_at: o.createdAt.toISOString(),
    package_ctc: Number(o.packageCtc),
  }));
}

export async function findStudentDeptStatusRows() {
  const rows = await prisma.student.findMany({
    where: { deletedAt: null },
    select: { department: true, placementStatus: true },
  });
  return rows.map((s) => ({
    department: s.department,
    placement_status: s.placementStatus,
  }));
}

export async function findOfferWithCompanyRows() {
  const rows = await prisma.offer.findMany({
    where: { deletedAt: null, offerStatus: { not: 'revoked' } },
    select: {
      packageCtc: true,
      company: {
        select: { name: true, industry: true },
      },
    },
  });
  return rows.map((o) => ({
    package_ctc: Number(o.packageCtc),
    companies: o.company ? { name: o.company.name, industry: o.company.industry } : null,
  }));
}

export async function findStudentYearStatusRows() {
  const rows = await prisma.student.findMany({
    where: { deletedAt: null },
    select: { year: true, placementStatus: true },
  });
  return rows.map((s) => ({
    year: s.year,
    placement_status: s.placementStatus,
  }));
}

export async function findCrossAnalyticsOffers() {
  const rows = await prisma.offer.findMany({
    where: { deletedAt: null, offerStatus: { not: 'revoked' } },
    select: {
      packageCtc: true,
      createdAt: true,
      student: { select: { department: true } },
      company: { select: { name: true, industry: true } },
      drive: { select: { batch: true } },
    },
  });

  return rows.map((o) => ({
    package_ctc: Number(o.packageCtc),
    created_at: o.createdAt.toISOString(),
    students: o.student ? { department: o.student.department } : null,
    companies: o.company ? { name: o.company.name, industry: o.company.industry } : null,
    job_drives: o.drive ? { batch: o.drive.batch } : null,
  }));
}

export async function findStudentReportRecord(studentId: string) {
  const s = await prisma.student.findFirst({
    where: { id: studentId, deletedAt: null },
    include: {
      user: { select: { name: true, email: true } },
      profiles: true,
    },
  });

  if (!s) {
    throw new Error('Student not found.');
  }

  return {
    id: s.id,
    register_number: s.registerNumber,
    department: s.department,
    year: s.year,
    cgpa: Number(s.cgpa),
    placement_status: s.placementStatus,
    verification_status: s.profiles[0]?.verificationStatus ?? 'pending',
    users: s.user ? { name: s.user.name, email: s.user.email } : null,
    student_profiles: s.profiles.map((p) => ({
      leetcode_count: p.leetcodeCount ?? 0,
      specializations: Array.isArray(p.specializations) ? (p.specializations as string[]) : [],
      verification_status: p.verificationStatus,
    })),
    student_academics: [{ cgpa: Number(s.cgpa) }],
  };
}

export async function findLeaderboardDataset(options?: {
  limit?: number;
  offset?: number;
  department?: string;
  year?: number;
}) {
  const limit = Math.min(Math.max(1, options?.limit ?? 500), 1000);
  const offset = Math.max(0, options?.offset ?? 0);

  const students = await prisma.student.findMany({
    where: {
      deletedAt: null,
      ...(options?.department ? { department: options.department } : {}),
      ...(options?.year ? { year: options.year } : {}),
    },
    select: { id: true, name: true, department: true, year: true, user: { select: { avatarUrl: true } } },
    orderBy: [{ name: 'asc' }, { id: 'asc' }],
    take: limit,
    skip: offset,
  });

  const studentIds = students.map((s) => s.id);
  if (studentIds.length === 0) {
    return {
      students: [],
      profiles: [],
      projects: [],
      offers: [],
      applications: [],
    };
  }

  const [profiles, projects, offers, applications] = await Promise.all([
    prisma.studentProfile.findMany({
      where: { studentId: { in: studentIds } },
      select: { studentId: true, leetcodeCount: true },
    }),
    prisma.studentProject.findMany({
      where: { studentId: { in: studentIds } },
      select: { studentId: true },
    }),
    prisma.offer.findMany({
      where: { studentId: { in: studentIds }, deletedAt: null, offerStatus: { not: 'revoked' } },
      select: { studentId: true, acceptanceStatus: true },
    }),
    prisma.application.findMany({
      where: { studentId: { in: studentIds }, deletedAt: null },
      select: { studentId: true },
    }),
  ]);

  return {
    students: students.map((s) => ({
      id: s.id,
      name: s.name,
      department: s.department,
      year: s.year,
      avatar_url: s.user?.avatarUrl || null,
    })),
    profiles: profiles.map((p) => ({
      student_id: p.studentId,
      leetcode_count: p.leetcodeCount,
    })),
    projects: projects.map((p) => ({
      student_id: p.studentId,
    })),
    offers: offers.map((o) => ({
      student_id: o.studentId,
      acceptance_status: o.acceptanceStatus,
    })),
    applications: applications.map((a) => ({
      student_id: a.studentId,
    })),
  };
}
