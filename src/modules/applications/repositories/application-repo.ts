import 'server-only';
import type { Prisma } from '@prisma/client';
import { prisma } from '@/infrastructure/database/prisma';
import { AppError } from '@/shared/errors/api-error';
import { recalculateStudentPlacementStatus } from '@/modules/state-engine/server';
import { formatRelativeTime } from '@/shared/utils';
import type { ApplicationFilterOptions, BulkOfferInput } from '../types';

function parseNumericCtc(value: string | number | null | undefined, fallback = 0): number {
  if (typeof value === 'number') return Number.isFinite(value) ? value : fallback;
  if (!value) return fallback;
  const match = String(value).match(/[\d.]+/);
  if (!match) return fallback;
  const parsed = Number.parseFloat(match[0]);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function mapOfferToSnake(o: {
  id: string;
  studentId: string | null;
  driveId: string | null;
  applicationId: string | null;
  companyId: string;
  roleTitle: string;
  packageCtc: Prisma.Decimal | number;
  offerStatus: string;
  acceptanceStatus: string;
  joiningStatus: string;
  joinedAt: Date | null;
  remarks: string | null;
  createdAt: Date;
  updatedAt: Date;
  deletedAt: Date | null;
}) {
  return {
    id: o.id,
    student_id: o.studentId,
    drive_id: o.driveId,
    application_id: o.applicationId,
    company_id: o.companyId,
    role_title: o.roleTitle,
    package_ctc: Number(o.packageCtc),
    offer_status: o.offerStatus,
    acceptance_status: o.acceptanceStatus,
    joining_status: o.joiningStatus,
    joined_at: o.joinedAt ? o.joinedAt.toISOString() : null,
    joining_date: o.joinedAt ? o.joinedAt.toISOString().split('T')[0] : null,
    remarks: o.remarks,
    created_at: o.createdAt.toISOString(),
    updated_at: o.updatedAt.toISOString(),
    deleted_at: o.deletedAt ? o.deletedAt.toISOString() : null,
  };
}

export async function findApplicationsFiltered(options: ApplicationFilterOptions = {}) {
  const hasDeptFilter = Boolean(options.department && options.department !== 'All Departments');
  const hasBatchFilter = Boolean(options.batch && options.batch !== 'All Batches');
  const hasSearch = Boolean(options.search && options.search.trim() !== '');

  const where: Prisma.ApplicationWhereInput = { deletedAt: null };

  if (options.driveId && options.driveId !== 'All Drives') {
    where.driveId = options.driveId;
  }

  const studentWhere: Prisma.StudentWhereInput = {};
  if (hasDeptFilter) {
    studentWhere.department = options.department;
  }
  if (hasSearch) {
    const q = options.search!.trim();
    studentWhere.OR = [
      { name: { contains: q, mode: 'insensitive' } },
      { registerNumber: { contains: q, mode: 'insensitive' } },
      { rollNumber: { contains: q, mode: 'insensitive' } },
    ];
  }
  if (hasDeptFilter || hasSearch) {
    where.student = { is: studentWhere };
  }

  if (hasBatchFilter) {
    where.drive = { is: { batch: options.batch } };
  }

  if (options.startDate || options.endDate) {
    where.appliedAt = {};
    if (options.startDate) where.appliedAt.gte = new Date(options.startDate);
    if (options.endDate) where.appliedAt.lte = new Date(options.endDate);
  }

  const limit = Math.min(Math.max(1, options.limit !== undefined ? options.limit : 500), 500);
  const offset = Math.max(0, options.offset !== undefined ? options.offset : 0);

  const rows = await prisma.application.findMany({
    where,
    include: {
      student: {
        select: {
          name: true,
          registerNumber: true,
          rollNumber: true,
          department: true,
          year: true,
          user: { select: { name: true } },
        },
      },
      drive: {
        select: {
          roleTitle: true,
          batch: true,
          company: { select: { name: true } },
        },
      },
    },
    orderBy: { updatedAt: 'desc' },
    skip: offset,
    take: limit,
  });

  return rows.map((a) => ({
    id: a.id,
    student_id: a.studentId,
    drive_id: a.driveId,
    status: a.status,
    applied_at: a.appliedAt.toISOString(),
    current_stage: a.currentStage,
    next_step: a.nextStep,
    package_ctc: a.packageCtc !== null ? Number(a.packageCtc) : null,
    outcome: a.outcome,
    created_at: a.createdAt.toISOString(),
    updated_at: a.updatedAt.toISOString(),
    deleted_at: a.deletedAt ? a.deletedAt.toISOString() : null,
    students: a.student
      ? {
          name: a.student.name,
          register_number: a.student.registerNumber,
          roll_number: a.student.rollNumber,
          department: a.student.department,
          year: a.student.year,
          users: a.student.user ? { name: a.student.user.name } : null,
        }
      : null,
    job_drives: a.drive
      ? {
          role_title: a.drive.roleTitle,
          batch: a.drive.batch,
          companies: a.drive.company ? { name: a.drive.company.name } : null,
        }
      : null,
  }));
}

export async function findStudentApplications(studentId: string) {
  if (!studentId || studentId.trim() === '') return [];
  try {
    const rows = await prisma.application.findMany({
      where: { studentId, deletedAt: null },
      include: {
        drive: {
          select: {
            companyId: true,
            roleTitle: true,
            driveType: true,
            packageCtc: true,
            location: true,
            eligibilityRules: true,
            company: {
              select: {
                id: true,
                name: true,
                logoUrl: true,
                themeColor: true,
              },
            },
          },
        },
      },
      orderBy: { appliedAt: 'desc' },
    });

    return rows.map((a) => ({
      id: a.id,
      student_id: a.studentId,
      drive_id: a.driveId,
      status: a.status,
      applied_at: a.appliedAt.toISOString(),
      current_stage: a.currentStage,
      next_step: a.nextStep,
      package_ctc: a.packageCtc !== null ? Number(a.packageCtc) : null,
      outcome: a.outcome,
      created_at: a.createdAt.toISOString(),
      updated_at: a.updatedAt.toISOString(),
      deleted_at: a.deletedAt ? a.deletedAt.toISOString() : null,
      job_drives: a.drive
        ? {
            company_id: a.drive.companyId,
            role_title: a.drive.roleTitle,
            drive_type: a.drive.driveType,
            package_ctc: a.drive.packageCtc,
            location: a.drive.location,
            eligibility_rules: a.drive.eligibilityRules,
            companies: a.drive.company
              ? {
                  id: a.drive.company.id,
                  name: a.drive.company.name,
                  logo_url: a.drive.company.logoUrl,
                  theme_color: a.drive.company.themeColor,
                }
              : null,
          }
        : null,
    }));
  } catch (err) {
    console.error('getStudentApplications exception:', err);
    return [];
  }
}

export async function findStudentAppliedDriveIds(studentId: string): Promise<string[]> {
  if (!studentId || studentId.trim() === '') return [];
  const rows = await prisma.application.findMany({
    where: { studentId, deletedAt: null },
    select: { driveId: true },
  });
  return rows.map((a) => a.driveId);
}

export async function findDriveForApplication(driveId: string) {
  const drive = await prisma.jobDrive.findUnique({
    where: { id: driveId },
    select: { id: true, roleTitle: true, eligibilityRules: true, status: true },
  });
  if (!drive) return null;
  return {
    id: drive.id,
    role_title: drive.roleTitle,
    eligibility_rules: drive.eligibilityRules,
    status: drive.status,
  };
}

export interface ApplicationCreationContext {
  drive: {
    id: string;
    roleTitle: string;
    status: string;
    batch: string | null;
    packageCtc: string | null;
    applicationStart: Date | null;
    applicationEnd: Date | null;
    driveEnd: Date | null;
    eligibilityRules: unknown;
  };
  student: {
    id: string;
    registerNumber: string;
    department: string;
    year: number;
    cgpa: unknown;
    activeArrears: number;
    historyOfBacklogs: boolean;
    workModePreference: string | null;
    acceptedOffers: Array<{ id: string; packageCtc: unknown }>;
  };
  activePolicy: {
    minCgpa: unknown;
    maxActiveArrears: number | null;
    allowHistoryOfBacklogs: boolean | null;
    maxOffersAllowed: number | null;
    upgradePolicyCtcMultiplier: unknown;
  } | null;
}

export async function createApplicationAtomic(params: {
  studentId: string;
  driveId: string;
  notes?: string | null;
  validateBeforeCreate?: (ctx: ApplicationCreationContext) => void | Promise<void>;
}) {
  const { studentId, driveId, notes = null, validateBeforeCreate } = params;

  try {
    return await prisma.$transaction(async (tx) => {
      // Acquire row-level lock on student to serialize concurrent apply/acceptOffer transactions
      await tx.$queryRawUnsafe('SELECT id FROM public.students WHERE id = $1::uuid FOR UPDATE', studentId);

      if (validateBeforeCreate) {
        const [drive, studentRow, activePolicy] = await Promise.all([
          tx.jobDrive.findFirst({
            where: { id: driveId, deletedAt: null },
            select: {
              id: true,
              roleTitle: true,
              status: true,
              batch: true,
              packageCtc: true,
              applicationStart: true,
              applicationEnd: true,
              driveEnd: true,
              eligibilityRules: true,
            },
          }),
          tx.student.findFirst({
            where: { id: studentId, deletedAt: null },
            select: {
              id: true,
              registerNumber: true,
              department: true,
              year: true,
              cgpa: true,
              activeArrears: true,
              historyOfBacklogs: true,
              profiles: {
                select: { workModePreference: true },
                take: 1,
              },
              offers: {
                where: { deletedAt: null, acceptanceStatus: 'accepted', offerStatus: { not: 'revoked' } },
                select: { id: true, packageCtc: true },
              },
            },
          }),
          tx.placementPolicy.findFirst({
            where: { isActive: true },
            orderBy: [{ isDefault: 'desc' }, { createdAt: 'desc' }],
            select: {
              minCgpa: true,
              maxActiveArrears: true,
              allowHistoryOfBacklogs: true,
              maxOffersAllowed: true,
              upgradePolicyCtcMultiplier: true,
            },
          }),
        ]);

        if (!drive) {
          throw new AppError('Placement drive not found.', 404, 'DRIVE_NOT_FOUND');
        }
        if (!studentRow) {
          throw new AppError('Student profile not found.', 403, 'FORBIDDEN');
        }

        await validateBeforeCreate({
          drive,
          student: {
            id: studentRow.id,
            registerNumber: studentRow.registerNumber,
            department: studentRow.department,
            year: studentRow.year,
            cgpa: studentRow.cgpa,
            activeArrears: studentRow.activeArrears,
            historyOfBacklogs: studentRow.historyOfBacklogs,
            workModePreference: studentRow.profiles[0]?.workModePreference ?? null,
            acceptedOffers: studentRow.offers,
          },
          activePolicy,
        });
      }

      const existing = await tx.application.findUnique({
        where: {
          studentId_driveId: { studentId, driveId },
        },
        select: { id: true },
      });

      if (existing) {
        throw new AppError('You have already applied to this placement drive.', 409, 'ALREADY_APPLIED');
      }

      const app = await tx.application.create({
        data: {
          studentId,
          driveId,
          status: 'Applied',
          currentStage: 'applied',
          appliedAt: new Date(),
        },
      });

      await tx.applicationTimeline.create({
        data: {
          applicationId: app.id,
          stageName: 'applied',
          fromStage: null,
          toStage: 'applied',
          fromStatus: null,
          toStatus: 'Applied',
          actorId: studentId,
          eventType: 'api',
          notes,
          eventAt: new Date(),
        },
      });

      await recalculateStudentPlacementStatus(studentId, tx);

      return {
        id: app.id,
        student_id: app.studentId,
        drive_id: app.driveId,
        status: app.status,
        current_stage: app.currentStage,
        applied_at: app.appliedAt.toISOString(),
        package_ctc: app.packageCtc ? Number(app.packageCtc) : null,
        outcome: app.outcome,
        created_at: app.createdAt.toISOString(),
        updated_at: app.updatedAt.toISOString(),
      };
    });
  } catch (err: unknown) {
    const code = typeof err === 'object' && err !== null && 'code' in err ? String((err as { code: unknown }).code) : '';
    if (code === 'P2002') {
      throw new AppError('You have already applied to this placement drive.', 409, 'ALREADY_APPLIED');
    }
    throw err;
  }
}

export async function updateApplicationOutcome(id: string, ctc: string) {
  await prisma.application.update({
    where: { id },
    data: { outcome: ctc },
  });
  return { success: true };
}

export async function findAllOffersWithDetails() {
  const rows = await prisma.offer.findMany({
    where: { deletedAt: null },
    orderBy: { createdAt: 'desc' },
    include: {
      student: {
        select: {
          id: true,
          name: true,
          registerNumber: true,
          user: { select: { name: true } },
        },
      },
      company: { select: { name: true } },
      drive: { select: { title: true } },
    },
  });

  return rows.map((o) => ({
    ...mapOfferToSnake(o),
    students: o.student
      ? {
          id: o.student.id,
          name: o.student.name,
          register_number: o.student.registerNumber,
          users: o.student.user ? { name: o.student.user.name } : null,
        }
      : null,
    companies: o.company ? { name: o.company.name } : null,
    job_drives: o.drive ? { title: o.drive.title } : null,
  }));
}

export async function deleteOfferById(id: string) {
  await prisma.offer.delete({ where: { id } });
  return true;
}

export async function updateOfferRecord(
  id: string,
  updates: {
    offer_status?: string;
    verification_status?: string;
    joining_date?: string | null;
    acceptance_status?: string;
    mismatch_flag?: boolean;
  }
) {
  const data: Prisma.OfferUpdateInput = { updatedAt: new Date() };
  if (updates.offer_status !== undefined) data.offerStatus = updates.offer_status;
  if (updates.acceptance_status !== undefined) data.acceptanceStatus = updates.acceptance_status;
  if (updates.joining_date !== undefined) {
    data.joinedAt = updates.joining_date ? new Date(updates.joining_date) : null;
  }

  const updated = await prisma.$transaction(async (tx) => {
    const offer = await tx.offer.update({
      where: { id },
      data,
    });

    if (updates.acceptance_status !== undefined || updates.offer_status !== undefined) {
      const nextAppStatus =
        offer.offerStatus === 'revoked'
          ? 'Rejected'
          : offer.acceptanceStatus === 'accepted'
          ? 'Accepted'
          : offer.acceptanceStatus === 'declined'
          ? 'Withdrawn'
          : undefined;
      if (nextAppStatus) {
        const appWhere = offer.applicationId
          ? { id: offer.applicationId }
          : offer.studentId && offer.driveId
          ? { studentId_driveId: { studentId: offer.studentId, driveId: offer.driveId } }
          : null;
        if (appWhere) {
          await tx.application.updateMany({
            where: appWhere,
            data: { status: nextAppStatus, updatedAt: new Date() },
          });
        }
      }
      if (offer.studentId) {
        await recalculateStudentPlacementStatus(offer.studentId, tx);
      }
    }
    return offer;
  });
  return mapOfferToSnake(updated);
}

export async function findStudentOffers(studentId: string) {
  if (!studentId || studentId.trim() === '') return [];
  try {
    const rows = await prisma.offer.findMany({
      where: { studentId, deletedAt: null },
      orderBy: { createdAt: 'desc' },
    });
    return rows.map(mapOfferToSnake);
  } catch {
    return [];
  }
}

export async function findApplicationIdForStudentDrive(studentId: string, driveId: string): Promise<string | null> {
  const app = await prisma.application.findUnique({
    where: {
      studentId_driveId: { studentId, driveId },
    },
    select: { id: true },
  });
  return app?.id ?? null;
}

export async function findOfferIdForStudentDrive(studentId: string, driveId: string): Promise<string | null> {
  const offer = await prisma.offer.findUnique({
    where: {
      studentId_driveId: { studentId, driveId },
    },
    select: { id: true },
  });
  return offer?.id ?? null;
}

export async function upsertOfferJoiningDateRecord(
  studentId: string,
  driveId: string,
  _companyId: string,
  _roleTitle: string,
  _packageCtc: string,
  joiningDate: string
) {
  const parsedJoinedAt = joiningDate ? new Date(joiningDate) : null;
  if (!parsedJoinedAt || Number.isNaN(parsedJoinedAt.getTime())) {
    throw new AppError('Invalid joining date.', 400, 'VALIDATION_ERROR');
  }

  const existing = await prisma.offer.findUnique({
    where: {
      studentId_driveId: { studentId, driveId },
    },
    select: {
      id: true,
      deletedAt: true,
      offerStatus: true,
      acceptanceStatus: true,
    },
  });

  if (!existing || existing.deletedAt) {
    throw new AppError('Offer record not found for joining date update.', 404, 'OFFER_NOT_FOUND');
  }

  if (existing.offerStatus === 'revoked' || existing.acceptanceStatus === 'declined') {
    throw new AppError('Cannot set joining date on a revoked or declined offer.', 409, 'INVALID_OFFER_STATE');
  }

  await prisma.offer.update({
    where: { id: existing.id },
    data: {
      joinedAt: parsedJoinedAt,
      updatedAt: new Date(),
    },
  });

  return { success: true };
}

export async function findStudentApplicationAndOfferStats(studentId: string) {
  const defaultStats = { active_count: 0, placed_count: 0, offered_count: 0 };
  if (!studentId || studentId.trim() === '') return defaultStats;

  try {
    const [apps, offers] = await Promise.all([
      prisma.application.findMany({
        where: { studentId, deletedAt: null },
        select: { status: true },
      }),
      prisma.offer.findMany({
        where: { studentId, deletedAt: null, offerStatus: { not: 'revoked' } },
        select: { id: true, acceptanceStatus: true },
      }),
    ]);
    const activeCount = apps.filter((a) => a.status !== 'Rejected' && a.status !== 'Withdrawn').length;
    const placedCount = offers.filter((o) => o.acceptanceStatus === 'accepted').length;
    const offeredCount = offers.length;
    return { active_count: activeCount, placed_count: placedCount, offered_count: offeredCount };
  } catch {
    return defaultStats;
  }
}

export async function bulkInsertOffersWithCompanyResolution(offersData: BulkOfferInput[]) {
  if (!offersData || offersData.length === 0) return [];

  const regNos = Array.from(new Set(offersData.map((o) => o.regNo).filter((r): r is string => Boolean(r))));
  const companyNames = Array.from(new Set(offersData.map((o) => o.company).filter((c): c is string => Boolean(c))));
  const driveTitles = Array.from(new Set(offersData.map((o) => o.driveTitle).filter((d): d is string => Boolean(d))));

  const students = await prisma.student.findMany({
    where: { registerNumber: { in: regNos }, deletedAt: null },
    select: { id: true, registerNumber: true },
  });
  const studentMap = new Map<string, string>();
  students.forEach((s) => studentMap.set(s.registerNumber, s.id));

  const companies = await prisma.company.findMany({
    where: { name: { in: companyNames }, deletedAt: null },
    select: { id: true, name: true },
  });
  const companyMap = new Map<string, string>();
  companies.forEach((c) => companyMap.set(c.name, c.id));

  const missingCompanyNames = companyNames.filter((name) => !companyMap.has(name));
  if (missingCompanyNames.length > 0) {
    const createdCompanies = await prisma.company.createManyAndReturn({
      data: missingCompanyNames.map((name) => ({ name, industry: 'Technology' })),
      select: { id: true, name: true },
    });
    createdCompanies.forEach((c) => companyMap.set(c.name, c.id));
  }

  const driveMap = new Map<string, string>();
  if (driveTitles.length > 0) {
    const drives = await prisma.jobDrive.findMany({
      where: { title: { in: driveTitles }, deletedAt: null },
      select: { id: true, title: true },
    });
    drives.forEach((d) => driveMap.set(d.title, d.id));
  }

  const offersPayload = offersData
    .map((item) => {
      const studentId = item.regNo ? studentMap.get(item.regNo) : undefined;
      if (!studentId) {
        console.error(`Student not found for regNo: ${item.regNo}`);
        return null;
      }
      const companyId = item.company ? companyMap.get(item.company) : undefined;
      if (!companyId) {
        console.error(`Failed to get/create company: ${item.company}`);
        return null;
      }
      const driveId = item.driveTitle ? driveMap.get(item.driveTitle) || null : null;
      const joinedDateStr = item.joiningDate || new Date().toISOString().split('T')[0];

      return {
        studentId,
        companyId,
        driveId,
        roleTitle: item.role || 'Software Engineer',
        packageCtc: parseNumericCtc(item.package, 6),
        acceptanceStatus: item.status || 'accepted',
        joinedAt: joinedDateStr ? new Date(joinedDateStr) : null,
        offerStatus: item.outcome || 'accepted',
      };
    })
    .filter((o): o is NonNullable<typeof o> => Boolean(o));

  if (offersPayload.length === 0) return [];

  const createdOffers = await prisma.offer.createManyAndReturn({
    data: offersPayload,
  });

  const affectedStudentIds = Array.from(
    new Set(offersPayload.map((o) => o.studentId).filter((id): id is string => Boolean(id)))
  );
  const RECALC_CHUNK = 5;
  for (let i = 0; i < affectedStudentIds.length; i += RECALC_CHUNK) {
    await Promise.all(
      affectedStudentIds.slice(i, i + RECALC_CHUNK).map((id) => recalculateStudentPlacementStatus(id))
    );
  }

  return createdOffers.map(mapOfferToSnake);
}

export async function findPendingApprovals() {
  try {
    const rows = await prisma.offer.findMany({
      where: { acceptanceStatus: 'pending', deletedAt: null, offerStatus: { not: 'revoked' } },
      orderBy: { createdAt: 'desc' },
      take: 4,
      select: {
        id: true,
        offerStatus: true,
        acceptanceStatus: true,
        roleTitle: true,
        createdAt: true,
        company: { select: { name: true } },
        student: {
          select: {
            name: true,
            department: true,
            user: { select: { name: true } },
          },
        },
      },
    });

    return rows.map((o) => {
      const studentName = o.student?.name || o.student?.user?.name || 'Unknown';
      const dept = o.student?.department || 'N/A';
      const companyName = o.company?.name || 'N/A';

      return {
        id: o.id,
        type: 'Offer Letter',
        target: `${studentName} (${dept})`,
        company: companyName,
        time: formatRelativeTime(o.createdAt.toISOString()),
        status: 'pending',
      };
    });
  } catch {
    return [];
  }
}

export async function reviewOfferApprovalAtomic(params: {
  offerId: string;
  approved: boolean;
  remarks?: string;
  reviewerId?: string;
}) {
  const { offerId, approved, remarks, reviewerId } = params;

  return prisma.$transaction(async (tx) => {
    const offer = await tx.offer.findUnique({
      where: { id: offerId },
      include: {
        student: {
          select: { userId: true },
        },
      },
    });

    if (!offer) {
      throw new Error('Offer not found.');
    }

    const acceptanceStatus = approved ? 'accepted' : 'declined';
    const offerStatus = approved ? 'accepted' : 'revoked';
    const decisionLabel = approved ? 'approved' : 'declined';

    const updated = await tx.offer.update({
      where: { id: offerId },
      data: {
        acceptanceStatus,
        offerStatus,
        remarks: remarks || null,
        updatedAt: new Date(),
      },
    });

    const syncedAppStatus = approved ? 'Accepted' : 'Rejected';
    const appWhere = updated.applicationId
      ? { id: updated.applicationId }
      : updated.studentId && updated.driveId
      ? { studentId_driveId: { studentId: updated.studentId, driveId: updated.driveId } }
      : null;
    if (appWhere) {
      await tx.application.updateMany({
        where: appWhere,
        data: { status: syncedAppStatus, updatedAt: new Date() },
      });
    }

    if (offer.studentId) {
      await recalculateStudentPlacementStatus(offer.studentId, tx);
    }

    if (offer.student?.userId) {
      await tx.notification.create({
        data: {
          userId: offer.student.userId,
          title: `Offer ${approved ? 'Accepted & Approved' : 'Review Decision'}`,
          message: `Your offer for ${offer.roleTitle} has been ${decisionLabel} by the placement office.${remarks ? ` Feedback: ${remarks}` : ''}`,
          type: approved ? 'success' : 'warning',
          isRead: false,
          link: '/progress',
        },
      });
    }

    await tx.auditLog.create({
      data: {
        actorUserId: reviewerId || null,
        entityType: 'offer',
        entityId: offerId,
        action: `offer_${decisionLabel}`,
        newDataJson: { approved, acceptanceStatus, offerStatus, remarks: remarks ?? null },
      },
    });

    return {
      id: updated.id,
      student_id: updated.studentId,
      drive_id: updated.driveId,
      company_id: updated.companyId,
      role_title: updated.roleTitle,
      package_ctc: Number(updated.packageCtc),
      offer_status: updated.offerStatus,
      acceptance_status: updated.acceptanceStatus,
      joining_status: updated.joiningStatus,
      remarks: updated.remarks,
      updated_at: updated.updatedAt.toISOString(),
    };
  });
}
