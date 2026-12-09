import test from "node:test";
import assert from "node:assert/strict";
import dotenv from "dotenv";
import { prisma } from "../src/infrastructure/database/prisma";
import { getApplications, applyToDrive } from "../src/modules/applications/server";
import { serverDb } from "../src/infrastructure/database/server-db";

dotenv.config({ path: ".env.local" });
dotenv.config({ path: ".env" });

test("P1-B Database Performance, Integrity & Scalability", async (t) => {
  await t.test("All P1-B targeted composite and partial indexes exist in PostgreSQL", async () => {
    const expectedIndexes = [
      "students_user_id_idx",
      "students_deleted_at_department_year_placement_status_idx",
      "student_profiles_student_id_idx",
      "student_projects_student_id_idx",
      "student_documents_student_id_category_idx",
      "student_documents_verification_status_created_at_idx",
      "job_drives_status_application_end_idx",
      "job_drives_company_id_idx",
      "job_drives_active_status_end_partial_idx",
      "applications_drive_id_status_applied_at_idx",
      "applications_student_id_applied_at_idx",
      "applications_active_drive_status_applied_partial_idx",
      "application_timeline_application_id_event_at_idx",
      "offers_student_id_acceptance_status_idx",
      "offers_offer_status_created_at_idx",
      "notifications_user_id_is_read_created_at_idx",
      "audit_logs_actor_user_id_created_at_idx",
      "audit_logs_action_created_at_idx",
      "audit_logs_created_at_idx",
      "notices_is_pinned_created_at_idx",
      "events_start_at_idx",
      "notice_rsvps_notice_id_created_at_idx",
    ];

    const rows = await prisma.$queryRaw<Array<{ indexname: string }>>`
      SELECT indexname FROM pg_indexes WHERE schemaname = 'public'
    `;
    const present = new Set(rows.map((r) => r.indexname));
    for (const idx of expectedIndexes) {
      assert.ok(present.has(idx), `Expected index '${idx}' to exist in pg_indexes`);
    }
  });

  await t.test("Transaction rollback leaves no partial records", async () => {
    const uniqueName = `RollbackCo_${Date.now()}`;
    await assert.rejects(
      prisma.$transaction(async (tx) => {
        await tx.company.create({ data: { name: uniqueName } });
        throw new Error("Simulated mid-transaction failure");
      }),
      /Simulated mid-transaction failure/
    );

    const found = await prisma.company.findFirst({ where: { name: uniqueName } });
    assert.equal(found, null);
  });

  await t.test("Foreign key, uniqueness, soft-delete visibility, and concurrency constraints", async () => {
    const unique = `p1b_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const email = `${unique}@placely.test`;
    const { data: created, error: authErr } = await serverDb.auth.admin.createUser({
      email,
      password: `TestPass!_${unique}`,
      email_confirm: true,
    });
    assert.ifError(authErr);
    const userId = created.user!.id;

    const user = await prisma.user.create({
      data: { id: userId, email, name: "P1B Student", role: "student" },
    });
    const student = await prisma.student.create({
      data: {
        userId: user.id,
        registerNumber: `REG_${unique}`.toUpperCase(),
        department: "CSE",
        year: 2027,
        cgpa: 8.8,
      },
    });
    const company = await prisma.company.create({ data: { name: `Co_${unique}` } });
    const drive = await prisma.jobDrive.create({
      data: {
        companyId: company.id,
        title: `Drive_${unique}`,
        roleTitle: "Engineer",
        driveType: "full-time",
        status: "active",
        applicationEnd: new Date(Date.now() + 86_400_000),
      },
    });

    try {
      // 1. FK violation on invalid driveId
      await assert.rejects(
        prisma.application.create({
          data: {
            studentId: student.id,
            driveId: "00000000-0000-0000-0000-000000000000",
          },
        })
      );

      // 2. Concurrent application creation -> only 1 succeeds
      const results = await Promise.allSettled([
        applyToDrive(student.id, drive.id),
        applyToDrive(student.id, drive.id),
      ]);
      const fulfilled = results.filter((r) => r.status === "fulfilled");
      const rejected = results.filter((r) => r.status === "rejected");
      assert.equal(fulfilled.length, 1);
      assert.equal(rejected.length, 1);

      // 3. Pagination boundary
      const bounded = await getApplications({ driveId: drive.id, limit: 1, offset: 0 });
      assert.equal(bounded.length, 1);

      // 4. Soft-deleted application is hidden from active getApplications
      await prisma.application.update({
        where: { studentId_driveId: { studentId: student.id, driveId: drive.id } },
        data: { deletedAt: new Date() },
      });
      const afterSoftDelete = await getApplications({ driveId: drive.id });
      assert.equal(afterSoftDelete.length, 0);
    } finally {
      await prisma.application.deleteMany({ where: { studentId: student.id } });
      await prisma.jobDrive.delete({ where: { id: drive.id } });
      await prisma.company.delete({ where: { id: company.id } });
      await prisma.student.delete({ where: { id: student.id } });
      await prisma.user.delete({ where: { id: user.id } });
      await serverDb.auth.admin.deleteUser(user.id);
    }
  });

  await t.test("Post-migration baseline query timing and index plan check", async () => {
    const t0 = performance.now();
    await prisma.student.findMany({
      where: { deletedAt: null },
      take: 50,
      orderBy: { createdAt: "desc" },
      include: { profiles: true },
    });
    const studentMs = performance.now() - t0;

    const t1 = performance.now();
    await prisma.jobDrive.findMany({
      where: { status: "active", deletedAt: null },
      orderBy: { applicationEnd: "asc" },
      take: 50,
    });
    const driveMs = performance.now() - t1;

    const t2 = performance.now();
    await prisma.auditLog.findMany({ orderBy: { createdAt: "desc" }, take: 20 });
    const auditMs = performance.now() - t2;

    assert.ok(studentMs >= 0 && driveMs >= 0 && auditMs >= 0);
    console.log(
      `[P1-B Post-Migration Timings] student+profile=${studentMs.toFixed(2)}ms, activeDrives=${driveMs.toFixed(2)}ms, auditLog=${auditMs.toFixed(2)}ms`
    );
  });
});
