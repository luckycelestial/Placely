import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { prisma } from "@/infrastructure/database/prisma";
import { resolveDbUserIdentity } from "@/modules/auth/services/session-server";
import { checkPolicyRole } from "@/modules/auth/policies/rpc-policies";
import { setOfferJoiningDate, getStudentOffers } from "@/modules/applications/services/offer-service";
import { getDashboardStats, getTrendData } from "@/modules/analytics/services/analytics-service";
import { getDrives, getCompanies } from "@/modules/placements/services/drive-service";
import { updateProfilePicture } from "@/modules/students/services/mutations-service";
import { findStudentDirectory } from "@/modules/students/repositories/student-repo";

test("Production Audit Regressions", async (t) => {
  const suffix = crypto.randomUUID().slice(0, 8);
  const userId = crypto.randomUUID();
  const studentId = crypto.randomUUID();
  const companyId = crypto.randomUUID();
  const driveId = crypto.randomUUID();

  await prisma.user.create({
    data: {
      id: userId,
      name: `Audit Student ${suffix}`,
      email: `audit-${suffix}@sece.ac.in`,
      role: "student",
      status: "active",
    },
  });

  await prisma.student.create({
    data: {
      id: studentId,
      userId,
      registerNumber: `AUD${suffix}`,
      name: `Audit Student ${suffix}`,
      department: "CSE",
      year: 2027,
    },
  });

  await prisma.company.create({
    data: {
      id: companyId,
      name: `Audit Corp ${suffix}`,
    },
  });

  await prisma.jobDrive.create({
    data: {
      id: driveId,
      companyId,
      title: `Audit Drive ${suffix}`,
      roleTitle: "SDE",
      driveType: "Full-Time",
      status: "published",
    },
  });

  t.after(async () => {
    await prisma.offer.deleteMany({ where: { studentId } }).catch(() => {});
    await prisma.application.deleteMany({ where: { studentId } }).catch(() => {});
    await prisma.jobDrive.deleteMany({ where: { id: driveId } }).catch(() => {});
    await prisma.company.deleteMany({ where: { id: companyId } }).catch(() => {});
    await prisma.student.deleteMany({ where: { id: studentId } }).catch(() => {});
    await prisma.user.deleteMany({ where: { id: userId } }).catch(() => {});
  });

  await t.test("AUD-001: setOfferJoiningDate cannot forge an offer or accept invalid dates", async () => {
    await assert.rejects(
      () => setOfferJoiningDate(studentId, driveId, companyId, "Fake Role", "99", "not-a-date"),
      (err: any) => err?.statusCode === 400
    );

    await assert.rejects(
      () => setOfferJoiningDate(studentId, driveId, companyId, "Fake Role", "99", "2027-06-01"),
      (err: any) => err?.statusCode === 404
    );

    const forgedCount = await prisma.offer.count({ where: { studentId, driveId } });
    assert.equal(forgedCount, 0);

    const revokedOffer = await prisma.offer.create({
      data: {
        studentId,
        driveId,
        companyId,
        roleTitle: "SDE",
        packageCtc: 10,
        offerStatus: "revoked",
        acceptanceStatus: "declined",
      },
    });

    await assert.rejects(
      () => setOfferJoiningDate(studentId, driveId, companyId, "SDE", "10", "2027-06-01"),
      (err: any) => err?.statusCode === 409
    );

    await prisma.offer.delete({ where: { id: revokedOffer.id } });
  });

  await t.test("AUD-002: Disabled user is rejected by resolveDbUserIdentity and guest is denied authenticated RPC", async () => {
    assert.equal(checkPolicyRole("authenticated", "guest"), false);

    const activeIdentity = await resolveDbUserIdentity({ id: userId, email: `audit-${suffix}@sece.ac.in` });
    assert.ok(activeIdentity);
    assert.equal(activeIdentity.role, "student");

    await prisma.user.update({
      where: { id: userId },
      data: { status: "disabled" },
    });

    const disabledIdentity = await resolveDbUserIdentity({ id: userId, email: `audit-${suffix}@sece.ac.in` });
    assert.equal(disabledIdentity, null);

    await prisma.user.update({
      where: { id: userId },
      data: { status: "active" },
    });
  });

  await t.test("AUD-003: Soft-deleted records are excluded from drives, companies, offers, and directory", async () => {
    await prisma.jobDrive.update({ where: { id: driveId }, data: { deletedAt: new Date() } });
    await prisma.company.update({ where: { id: companyId }, data: { deletedAt: new Date() } });
    await prisma.student.update({ where: { id: studentId }, data: { deletedAt: new Date() } });

    const [drives, companies, directory, offers, stats] = await Promise.all([
      getDrives({ search: `Audit Drive ${suffix}` }),
      getCompanies({ search: `Audit Corp ${suffix}` }),
      findStudentDirectory(500),
      getStudentOffers(studentId),
      getDashboardStats(),
    ]);

    assert.equal(drives.some((d) => d.id === driveId), false);
    assert.equal(companies.some((c) => c.id === companyId), false);
    assert.equal(directory.some((s) => s.id === studentId), false);
    assert.equal(offers.length, 0);
    assert.ok(typeof stats.totalStudents === "number" && stats.totalStudents >= 0);
  });

  await t.test("AUD-004: updateProfilePicture rejects unsafe URLs", async () => {
    await assert.rejects(
      () => updateProfilePicture(userId, "javascript:alert(1)"),
      (err: any) => err?.statusCode === 400
    );
  });

  await t.test("AUD-006: getTrendData returns an array without throwing", async () => {
    const trends = await getTrendData();
    assert.ok(Array.isArray(trends));
  });
});
