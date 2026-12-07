import "server-only";
import { Prisma } from "@prisma/client";
import { prisma } from "@/infrastructure/database/prisma";

export async function findSettingByKey<T>(key: string): Promise<T | null> {
  try {
    const row = await prisma.setting.findUnique({
      where: { settingKey: key },
      select: { settingValueJson: true },
    });
    return (row?.settingValueJson as T | undefined) ?? null;
  } catch (error) {
    console.warn(`Error fetching setting key ${key}:`, error);
    return null;
  }
}

export async function upsertSettingByKey<T>(key: string, value: T): Promise<void> {
  const jsonValue = value as Prisma.InputJsonValue;
  await prisma.setting.upsert({
    where: { settingKey: key },
    update: {
      settingValueJson: jsonValue,
      updatedAt: new Date(),
    },
    create: {
      settingKey: key,
      settingValueJson: jsonValue,
    },
  });
}

export async function findActiveAdminTasks() {
  return prisma.adminTask.findMany({
    where: { isActive: true },
    select: { id: true, title: true, count: true },
    orderBy: { createdAt: "asc" },
  });
}

export async function insertAuditLog(data: Record<string, unknown>) {
  try {
    await prisma.auditLog.create({
      data: {
        actorUserId: (data.actor_user_id as string | undefined) || null,
        entityType: String(data.entity_type || "system"),
        entityId: String(data.entity_id || "unknown"),
        action: String(data.action || "UPDATE"),
        oldDataJson: (data.old_data_json as Prisma.InputJsonValue | undefined) ?? undefined,
        newDataJson: (data.new_data_json as Prisma.InputJsonValue | undefined) ?? undefined,
      },
    });
  } catch (error) {
    console.error("Failed to log audit:", error);
  }
}

export async function fetchTableMetricsCounts() {
  const startTime = Date.now();

  const [
    users,
    students,
    job_drives,
    applications,
    offers,
    student_documents,
    background_jobs,
    audit_logs,
    pendingJobsCount,
    failedJobsCount,
  ] = await Promise.all([
    prisma.user.count(),
    prisma.student.count(),
    prisma.jobDrive.count(),
    prisma.application.count(),
    prisma.offer.count(),
    prisma.studentDocument.count(),
    prisma.backgroundJob.count(),
    prisma.auditLog.count(),
    prisma.backgroundJob.count({ where: { status: "pending" } }),
    prisma.backgroundJob.count({ where: { status: "failed" } }),
  ]);

  return {
    dbLatencyMs: Date.now() - startTime,
    rowCounts: {
      users,
      students,
      job_drives,
      applications,
      offers,
      student_documents,
      background_jobs,
      audit_logs,
    },
    pendingJobsCount,
    failedJobsCount,
  };
}
