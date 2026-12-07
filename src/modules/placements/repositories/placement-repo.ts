import 'server-only';
import { prisma } from '@/infrastructure/database/prisma';
import type { Prisma } from '@prisma/client';

export async function deleteDriveAtomic(driveId: string) {
  await prisma.$transaction(async (tx) => {
    await tx.offer.deleteMany({ where: { driveId } });
    await tx.application.deleteMany({ where: { driveId } });
    await tx.driveRound.deleteMany({ where: { driveId } });
    await tx.jobDrive.delete({ where: { id: driveId } });
  });
  return true;
}

export async function deleteCompanyAtomic(companyId: string) {
  await prisma.$transaction(async (tx) => {
    const drives = await tx.jobDrive.findMany({
      where: { companyId },
      select: { id: true },
    });
    const driveIds = drives.map((d) => d.id);

    if (driveIds.length > 0) {
      await tx.offer.deleteMany({ where: { driveId: { in: driveIds } } });
      await tx.application.deleteMany({ where: { driveId: { in: driveIds } } });
      await tx.driveRound.deleteMany({ where: { driveId: { in: driveIds } } });
      await tx.jobDrive.deleteMany({ where: { id: { in: driveIds } } });
    }

    await tx.offer.deleteMany({ where: { companyId } });
    await tx.company.delete({ where: { id: companyId } });
  });
  return true;
}

export async function updateAllDriveStagesAtomic(stages: unknown[]) {
  const drives = await prisma.jobDrive.findMany({
    select: { id: true, eligibilityRules: true },
  });

  if (drives.length > 0) {
    await prisma.$transaction(
      drives.map((drive) => {
        const currentRules = (drive.eligibilityRules as Record<string, unknown>) || {};
        const updatedRules = { ...currentRules, stages } as Prisma.InputJsonValue;
        return prisma.jobDrive.update({
          where: { id: drive.id },
          data: { eligibilityRules: updatedRules },
        });
      })
    );
  }
  return { success: true };
}

export async function updateDriveStagesById(driveId: string, stages: unknown[]) {
  const drive = await prisma.jobDrive.findUnique({
    where: { id: driveId },
    select: { eligibilityRules: true },
  });
  const currentRules = (drive?.eligibilityRules as Record<string, unknown>) || {};
  const updatedRules = { ...currentRules, stages } as Prisma.InputJsonValue;

  await prisma.jobDrive.update({
    where: { id: driveId },
    data: { eligibilityRules: updatedRules },
  });
  return { success: true };
}

export async function findActivePlacementPolicies() {
  return prisma.placementPolicy.findMany({
    where: { isActive: true },
    orderBy: [{ isDefault: 'desc' }, { createdAt: 'desc' }],
  });
}
