import 'server-only';
import type { Company, DriveTemplate, JobDrive, Prisma } from '@prisma/client';
import { prisma } from '@/infrastructure/database/prisma';
import { DEFAULT_DEPARTMENTS } from '@/shared/constants/departments';
import { getSettingByKey } from '@/modules/administration/server';
import {
  deleteDriveAtomic,
  deleteCompanyAtomic,
  updateAllDriveStagesAtomic,
  updateDriveStagesById,
  findActivePlacementPolicies,
} from '../repositories/placement-repo';
import type { DriveInput } from '../types';

export type { DriveInput };

function mapDriveToSnake(d: JobDrive) {
  return {
    id: d.id,
    company_id: d.companyId,
    title: d.title,
    role_title: d.roleTitle,
    drive_type: d.driveType,
    package_ctc: d.packageCtc,
    location: d.location,
    job_description: d.jobDescription,
    eligibility_rules: d.eligibilityRules,
    application_start: d.applicationStart ? d.applicationStart.toISOString() : null,
    application_end: d.applicationEnd ? d.applicationEnd.toISOString() : null,
    drive_start: d.driveStart ? d.driveStart.toISOString() : null,
    drive_end: d.driveEnd ? d.driveEnd.toISOString() : null,
    status: d.status,
    batch: d.batch,
    created_by: d.createdBy,
    created_at: d.createdAt.toISOString(),
    updated_at: d.updatedAt.toISOString(),
    deleted_at: d.deletedAt ? d.deletedAt.toISOString() : null,
  };
}

function mapCompanyToSnake(c: Company) {
  return {
    id: c.id,
    name: c.name,
    website: c.website,
    industry: c.industry,
    hr_name: c.hrName,
    hr_email: c.hrEmail,
    hr_phone: c.hrPhone,
    status: c.status,
    logo_url: c.logoUrl,
    theme_color: c.themeColor,
    created_at: c.createdAt.toISOString(),
    updated_at: c.updatedAt.toISOString(),
    deleted_at: c.deletedAt ? c.deletedAt.toISOString() : null,
  };
}

function mapTemplateToSnake(t: DriveTemplate) {
  return {
    id: t.id,
    name: t.name,
    role_title: t.roleTitle,
    drive_type: t.driveType,
    package_ctc: t.packageCtc,
    location: t.location,
    eligibility_rules: t.eligibilityRules,
    job_description: t.jobDescription,
    created_at: t.createdAt.toISOString(),
    updated_at: t.updatedAt.toISOString(),
  };
}

export async function getDrives(options: {
  search?: string;
  status?: string;
  excludeCompleted?: boolean;
  type?: string;
  batch?: string;
  maskCompanyForStudent?: boolean;
} = {}) {
  const hideCompanyIdentity = options.maskCompanyForStudent
    ? await getSettingByKey<boolean>('hide_drive_company_identity', false)
    : false;

  const where: Prisma.JobDriveWhereInput = { deletedAt: null };

  if (options.status && options.status !== 'All') {
    where.status = options.status.toLowerCase();
  } else if (options.excludeCompleted) {
    where.status = { not: 'completed' };
  }

  if (options.type && options.type !== 'All') {
    where.driveType = options.type;
  }

  if (options.batch && options.batch !== 'All') {
    where.batch = options.batch;
  }

  if (options.search && options.search.trim() !== '') {
    const q = options.search.trim();
    where.OR = hideCompanyIdentity
      ? [
          { title: { contains: q, mode: 'insensitive' } },
          { roleTitle: { contains: q, mode: 'insensitive' } },
        ]
      : [
          { title: { contains: q, mode: 'insensitive' } },
          { roleTitle: { contains: q, mode: 'insensitive' } },
          { company: { name: { contains: q, mode: 'insensitive' } } },
        ];
  }

  const rows = await prisma.jobDrive.findMany({
    where,
    include: {
      company: {
        select: {
          name: true,
          logoUrl: true,
          themeColor: true,
        },
      },
      _count: {
        select: { applications: { where: { deletedAt: null } } },
      },
    },
    orderBy: { createdAt: 'desc' },
  });

  return rows.map((d) => {
    const base = mapDriveToSnake(d);
    if (hideCompanyIdentity) {
      return {
        ...base,
        company_name: 'Confidential Company',
        company_logo: null,
        companies: {
          name: 'Confidential Company',
          logo_url: null,
          theme_color: null,
        },
        applications: [{ count: d._count.applications }],
      };
    }
    return {
      ...base,
      companies: d.company
        ? {
            name: d.company.name,
            logo_url: d.company.logoUrl,
            theme_color: d.company.themeColor,
          }
        : null,
      applications: [{ count: d._count.applications }],
    };
  });
}

export async function getCompanies(options: { search?: string } = {}) {
  const where: Prisma.CompanyWhereInput = { deletedAt: null };
  if (options.search) {
    where.name = { contains: options.search, mode: 'insensitive' };
  }

  const rows = await prisma.company.findMany({
    where,
    orderBy: { name: 'asc' },
  });
  return rows.map(mapCompanyToSnake);
}

export async function getDistinctBatches(): Promise<string[]> {
  const currentYear = new Date().getFullYear();
  try {
    const rows = await prisma.jobDrive.findMany({
      where: { deletedAt: null },
      select: { batch: true },
    });

    const years = new Set<string>();
    years.add(String(currentYear));
    years.add(String(currentYear + 1));

    rows.forEach((row) => {
      const b = row.batch || String(currentYear);
      years.add(b);
    });

    return Array.from(years).sort((a, b) => Number(b) - Number(a));
  } catch {
    return [String(currentYear + 1), String(currentYear)];
  }
}

export async function getDistinctDepartments(): Promise<string[]> {
  try {
    const [setting, rows] = await Promise.all([
      prisma.setting.findUnique({ where: { settingKey: 'departments' }, select: { settingValueJson: true } }),
      prisma.student.findMany({
        where: { deletedAt: null },
        select: { department: true },
        distinct: ['department'],
      }),
    ]);

    const depts = new Set<string>(
      Array.isArray(setting?.settingValueJson)
        ? setting.settingValueJson.filter((d): d is string => typeof d === 'string' && d.trim().length > 0)
        : []
    );
    rows.forEach((s) => {
      if (s.department) depts.add(s.department);
    });
    return depts.size > 0 ? Array.from(depts).sort() : [...DEFAULT_DEPARTMENTS];
  } catch {
    return [...DEFAULT_DEPARTMENTS];
  }
}

interface DriveNoticePayload {
  company_id: string;
  role_title: string;
  application_start?: string | null;
  application_end?: string | null;
  package_ctc: string | number | null;
  location?: string | null;
}

async function triggerNoticeOnPublication(drive: DriveNoticePayload) {
  try {
    const company = await prisma.company.findUnique({
      where: { id: drive.company_id },
      select: { name: true },
    });

    const companyName = company?.name || 'Partner Company';
    const noticeTitle = `New Placement Drive: ${companyName} is hiring for ${drive.role_title}!`;

    const existing = await prisma.notice.findFirst({
      where: { title: noticeTitle },
      select: { id: true },
    });
    if (existing) return;

    const startDateFormatted = drive.application_start
      ? new Date(drive.application_start).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })
      : 'Immediate';
    const deadlineFormatted = drive.application_end
      ? new Date(drive.application_end).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })
      : 'N/A';

    await prisma.notice.create({
      data: {
        title: noticeTitle,
        content: `${companyName} has launched a new recruitment drive for the position of ${drive.role_title}.\n\nPackage: ${drive.package_ctc ?? 'N/A'} | Location: ${drive.location ?? 'N/A'}\nApplication Window: ${startDateFormatted} to ${deadlineFormatted}\n\nHead over to the Job Opportunities hub to check eligibility and apply now!`,
        isPinned: false,
      },
    });
  } catch (err) {
    console.error('Failed to automatically post notice for drive publication:', err);
  }
}

export async function createDrive(driveData: DriveInput) {
  const created = await prisma.jobDrive.create({
    data: {
      companyId: driveData.company_id,
      roleTitle: driveData.role_title,
      driveType: driveData.drive_type,
      packageCtc: driveData.package_ctc ? String(driveData.package_ctc) : null,
      location: driveData.location ?? null,
      applicationStart: driveData.application_start ? new Date(driveData.application_start) : null,
      applicationEnd: driveData.application_end ? new Date(driveData.application_end) : null,
      batch: driveData.batch || null,
      eligibilityRules: (driveData.eligibility_rules ?? undefined) as Prisma.InputJsonValue | undefined,
      status: driveData.status || 'published',
      title: driveData.title || `${driveData.role_title} Drive`,
    },
  });

  const mapped = mapDriveToSnake(created);
  if (mapped.status === 'published') {
    await triggerNoticeOnPublication(mapped);
  }

  return mapped;
}

export async function updateDrive(id: string, driveData: DriveInput) {
  const updated = await prisma.jobDrive.update({
    where: { id },
    data: {
      companyId: driveData.company_id,
      roleTitle: driveData.role_title,
      driveType: driveData.drive_type,
      packageCtc: driveData.package_ctc ? String(driveData.package_ctc) : null,
      location: driveData.location ?? null,
      applicationStart: driveData.application_start ? new Date(driveData.application_start) : null,
      applicationEnd: driveData.application_end ? new Date(driveData.application_end) : null,
      batch: driveData.batch || null,
      eligibilityRules: (driveData.eligibility_rules ?? undefined) as Prisma.InputJsonValue | undefined,
      status: driveData.status || 'published',
      title: driveData.title || `${driveData.role_title} Drive`,
    },
  });

  const mapped = mapDriveToSnake(updated);
  if (mapped.status === 'published') {
    await triggerNoticeOnPublication(mapped);
  }

  return mapped;
}

export async function deleteDrive(id: string) {
  return deleteDriveAtomic(id);
}

export async function createCompany(companyData: Record<string, unknown>) {
  const created = await prisma.company.create({
    data: {
      name: String(companyData.name ?? ''),
      website: (companyData.website as string | null | undefined) ?? null,
      industry: (companyData.industry as string | null | undefined) ?? null,
      hrName: (companyData.hr_name as string | null | undefined) ?? null,
      hrEmail: (companyData.hr_email as string | null | undefined) ?? null,
      hrPhone: (companyData.hr_phone as string | null | undefined) ?? null,
      status: (companyData.status as string | undefined) ?? 'active',
      logoUrl: (companyData.logo_url as string | null | undefined) ?? null,
      themeColor: (companyData.theme_color as string | null | undefined) ?? null,
    },
  });
  return mapCompanyToSnake(created);
}

export async function updateCompany(id: string, companyData: Record<string, unknown>) {
  const data: Prisma.CompanyUpdateInput = {};
  if (companyData.name !== undefined) data.name = String(companyData.name);
  if (companyData.website !== undefined) data.website = (companyData.website as string | null) ?? null;
  if (companyData.industry !== undefined) data.industry = (companyData.industry as string | null) ?? null;
  if (companyData.hr_name !== undefined) data.hrName = (companyData.hr_name as string | null) ?? null;
  if (companyData.hr_email !== undefined) data.hrEmail = (companyData.hr_email as string | null) ?? null;
  if (companyData.hr_phone !== undefined) data.hrPhone = (companyData.hr_phone as string | null) ?? null;
  if (companyData.status !== undefined) data.status = String(companyData.status);
  if (companyData.logo_url !== undefined) data.logoUrl = (companyData.logo_url as string | null) ?? null;
  if (companyData.theme_color !== undefined) data.themeColor = (companyData.theme_color as string | null) ?? null;

  const updated = await prisma.company.update({
    where: { id },
    data,
  });
  return mapCompanyToSnake(updated);
}

export async function deleteCompany(id: string) {
  return deleteCompanyAtomic(id);
}

export async function getTemplates() {
  const rows = await prisma.driveTemplate.findMany({
    orderBy: { createdAt: 'desc' },
  });
  return rows.map(mapTemplateToSnake);
}

export async function createTemplate(templateData: Record<string, unknown>) {
  const created = await prisma.driveTemplate.create({
    data: {
      name: String(templateData.name ?? ''),
      roleTitle: (templateData.role_title as string | null | undefined) ?? null,
      driveType: (templateData.drive_type as string | null | undefined) ?? null,
      packageCtc: templateData.package_ctc ? String(templateData.package_ctc) : null,
      location: (templateData.location as string | null | undefined) ?? null,
      eligibilityRules: (templateData.eligibility_rules ?? undefined) as Prisma.InputJsonValue | undefined,
      jobDescription: (templateData.job_description as string | null | undefined) ?? null,
    },
  });
  return mapTemplateToSnake(created);
}

export async function updateTemplate(id: string, templateData: Record<string, unknown>) {
  const data: Prisma.DriveTemplateUpdateInput = {};
  if (templateData.name !== undefined) data.name = String(templateData.name);
  if (templateData.role_title !== undefined) data.roleTitle = (templateData.role_title as string | null) ?? null;
  if (templateData.drive_type !== undefined) data.driveType = (templateData.drive_type as string | null) ?? null;
  if (templateData.package_ctc !== undefined) {
    data.packageCtc = templateData.package_ctc ? String(templateData.package_ctc) : null;
  }
  if (templateData.location !== undefined) data.location = (templateData.location as string | null) ?? null;
  if (templateData.eligibility_rules !== undefined) {
    data.eligibilityRules = templateData.eligibility_rules as Prisma.InputJsonValue;
  }
  if (templateData.job_description !== undefined) {
    data.jobDescription = (templateData.job_description as string | null) ?? null;
  }

  const updated = await prisma.driveTemplate.update({
    where: { id },
    data,
  });
  return mapTemplateToSnake(updated);
}

export async function deleteTemplate(id: string) {
  await prisma.driveTemplate.delete({ where: { id } });
  return true;
}

export async function updateDriveStages(driveId: string, stages: unknown[]) {
  return updateDriveStagesById(driveId, stages);
}

export async function updateAllDriveStages(stages: unknown[]) {
  return updateAllDriveStagesAtomic(stages);
}

export async function getPlacementPolicies() {
  return findActivePlacementPolicies();
}

export async function reviewDriveApproval(params: {
  driveId: string;
  action: 'approved' | 'rejected';
  feedback?: string;
  reviewerId?: string;
}) {
  const { driveId, action, feedback, reviewerId } = params;
  const status = action === 'approved' ? 'active' : 'draft';

  const updated = await prisma.$transaction(async (tx) => {
    const drive = await tx.jobDrive.update({
      where: { id: driveId },
      data: {
        status,
        updatedAt: new Date(),
      },
    });

    await tx.auditLog.create({
      data: {
        actorUserId: reviewerId || null,
        entityType: 'job_drive',
        entityId: driveId,
        action: `drive_${action}`,
        newDataJson: { status, feedback: feedback ?? null },
      },
    });

    return drive;
  });

  return mapDriveToSnake(updated);
}
