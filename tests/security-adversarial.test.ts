import test from "node:test";
import assert from "node:assert/strict";
import dotenv from "dotenv";
import { createClient } from "@supabase/supabase-js";
import { NextRequest } from "next/server";
import { POST as rpcHandler } from "../src/app/api/rpc/route";
import { GET as uploadGet, POST as uploadPost, DELETE as uploadDelete } from "../src/app/api/upload/route";
import { proxy } from "../src/proxy";
import { serverDb } from "../src/infrastructure/database/server-db";
import { prisma } from "../src/infrastructure/database/prisma";

dotenv.config({ path: ".env.local" });
dotenv.config({ path: ".env" });

async function createSecUser(role: "student" | "staff" | "admin") {
  const unique = `sec_${role}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const email = `${unique}@placely.test`;
  const password = `SecPass!_${unique}`;

  const { data: created, error } = await serverDb.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
  });
  if (error || !created.user) throw new Error(`Create user failed: ${error?.message}`);
  const userId = created.user.id;

  await prisma.user.create({ data: { id: userId, email, name: `Sec ${role}`, role } });

  let studentId: string | undefined;
  if (role === "student") {
    const s = await prisma.student.create({
      data: {
        userId,
        name: `Sec Student`,
        registerNumber: `SEC_${unique}`.toUpperCase(),
        department: "CSE",
        year: 2027,
        cgpa: 8.5,
      },
    });
    studentId = s.id;
    await prisma.userConsent.createMany({
      data: [
        { userId, policyType: "privacy_notice", policyVersion: "2026-12-09", consentCategory: "required", granted: true },
        { userId, policyType: "terms_of_service", policyVersion: "2026-12-09", consentCategory: "required", granted: true },
      ],
    });
  }

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || "http://127.0.0.1:54321";
  const anonKey =
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_DEFAULT_KEY ||
    "";
  const client = createClient(supabaseUrl, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: signInData, error: signInErr } = await client.auth.signInWithPassword({ email, password });
  if (signInErr || !signInData.session?.access_token) {
    throw new Error(`SignIn failed: ${signInErr?.message}`);
  }

  return {
    userId,
    studentId,
    token: signInData.session.access_token,
    cleanup: async () => {
      if (studentId) {
        await prisma.studentDocument.deleteMany({ where: { studentId } });
        await prisma.student.deleteMany({ where: { id: studentId } });
      }
      await prisma.auditLog.deleteMany({ where: { actorUserId: userId } });
      await prisma.user.deleteMany({ where: { id: userId } });
      await serverDb.auth.admin.deleteUser(userId);
    },
  };
}

test("P2-C Adversarial Security Assessment", async (t) => {
  const studentA = await createSecUser("student");
  const studentB = await createSecUser("student");
  const staff = await createSecUser("staff");
  const admin = await createSecUser("admin");

  t.after(async () => {
    await studentA.cleanup();
    await studentB.cleanup();
    await staff.cleanup();
    await admin.cleanup();
  });

  await t.test("IDOR & Vertical Privilege Escalation: Student and Staff boundaries are enforced", async () => {
    // Student A cannot read Student B's profile, apps, offers, or documents
    for (const action of [
      "getStudentProfile",
      "getStudentApplications",
      "getStudentOffers",
      "getStudentDocuments",
    ]) {
      const res = await rpcHandler(
        new Request("http://localhost:3000/api/rpc", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${studentA.token}`,
          },
          body: JSON.stringify({ action, args: [studentB.studentId] }),
        })
      );
      assert.equal(res.status, 403, `Expected 403 IDOR block for ${action}`);
    }

    // Staff cannot invoke admin-only RPC actions
    for (const action of ["deleteStudent", "deleteDrive", "getInfrastructureMetrics"]) {
      const args = action === "getInfrastructureMetrics" ? [] : [studentB.studentId];
      const res = await rpcHandler(
        new Request("http://localhost:3000/api/rpc", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${staff.token}`,
          },
          body: JSON.stringify({ action, args }),
        })
      );
      assert.equal(res.status, 403, `Expected 403 vertical escalation block for staff calling ${action}`);
    }
  });

  await t.test("Injection & Malformed JSON: SQLi payloads and invalid JSON fail safely", async () => {
    const badJsonRes = await rpcHandler(
      new Request("http://localhost:3000/api/rpc", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${admin.token}`,
        },
        body: "{invalid-json",
      })
    );
    assert.equal(badJsonRes.status, 400);

    // Harmless SQLi string in search parameter -> safely parameterized, 200 OK, table intact
    const sqliRes = await rpcHandler(
      new Request("http://localhost:3000/api/rpc", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${admin.token}`,
        },
        body: JSON.stringify({
          action: "getStudents",
          args: [{ search: "' OR 1=1; DROP TABLE students; --", pageSize: 10 }],
        }),
      })
    );
    assert.equal(sqliRes.status, 200);
    const count = await prisma.student.count();
    assert.ok(count > 0);
  });

  await t.test("File Upload Security: Blocks spoofed MIME magic bytes, path traversal, and verified-doc replacement/deletion", async () => {
    // 1. Spoofed PDF (HTML/XSS bytes declared as application/pdf) -> 415
    const form = new FormData();
    form.append(
      "file",
      new File(["<html><script>alert(1)</script></html>"], "evil.pdf", {
        type: "application/pdf",
      })
    );
    form.append("category", "document");
    const spoofRes = await uploadPost(
      new NextRequest("http://localhost:3000/api/upload", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${studentA.token}`,
          "x-forwarded-for": "198.51.100.80",
        },
        body: form,
      })
    );
    assert.equal(spoofRes.status, 415);

    // 2. Path traversal on GET / DELETE -> 400
    const travGet = await uploadGet(
      new NextRequest("http://localhost:3000/api/upload?fileId=../../etc/passwd", {
        headers: {
          Authorization: `Bearer ${studentA.token}`,
          "x-forwarded-for": "198.51.100.81",
        },
      })
    );
    assert.equal(travGet.status, 400);

    // 3. Verified document cannot be replaced or deleted by student
    const verifiedFileId = `verified_drive_file_${Date.now()}`;
    await prisma.studentDocument.create({
      data: {
        studentId: studentA.studentId!,
        documentType: "Resume",
        title: "Verified Resume",
        url: `/api/upload?fileId=${verifiedFileId}`,
        driveFileId: verifiedFileId,
        verificationStatus: "verified",
      },
    });

    const delVerified = await uploadDelete(
      new NextRequest(`http://localhost:3000/api/upload?fileId=${verifiedFileId}`, {
        method: "DELETE",
        headers: {
          Authorization: `Bearer ${studentA.token}`,
          "x-forwarded-for": "198.51.100.82",
        },
      })
    );
    assert.equal(delVerified.status, 403);

    const replaceForm = new FormData();
    replaceForm.append(
      "file",
      new File(["%PDF-1.4\n%fake-pdf-header"], "new.pdf", { type: "application/pdf" })
    );
    replaceForm.append("category", "document");
    replaceForm.append("replaceFileId", verifiedFileId);
    const replaceVerified = await uploadPost(
      new NextRequest("http://localhost:3000/api/upload", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${studentA.token}`,
          "x-forwarded-for": "198.51.100.83",
        },
        body: replaceForm,
      })
    );
    assert.equal(replaceVerified.status, 403);
  });

  await t.test("PostgreSQL RLS: Anonymous role cannot read PII tables", async () => {
    for (const table of ["students", "users", "applications", "offers", "audit_logs", "student_projects", "settings"]) {
      let rowsCount = 0;
      let blocked = false;
      try {
        const res = await prisma.$transaction(async (tx) => {
          await tx.$executeRawUnsafe("SET LOCAL ROLE anon");
          return tx.$queryRawUnsafe<Array<unknown>>(`SELECT * FROM public.${table} LIMIT 5`);
        });
        rowsCount = res.length;
      } catch {
        blocked = true;
      }
      assert.ok(blocked || rowsCount === 0, `Anon role must not read rows from ${table}`);
    }
  });

  await t.test("PostgreSQL RLS: No permissive public policies, student_projects RLS enabled, and cross-student isolation", async () => {
    const publicPols = await prisma.$queryRawUnsafe<Array<{ tablename: string; policyname: string }>>(`
      SELECT tablename, policyname FROM pg_policies
      WHERE schemaname = 'public'
        AND (policyname ILIKE 'Allow public%' OR ('public' = ANY(roles) AND (qual = 'true' OR with_check = 'true')))
    `);
    assert.equal(publicPols.length, 0, "No Allow public or permissive {public} policies may remain");

    const projRls = await prisma.$queryRawUnsafe<Array<{ rls: boolean }>>(`
      SELECT c.relrowsecurity AS rls
      FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public' AND c.relname = 'student_projects'
    `);
    assert.equal(projRls[0]?.rls, true, "student_projects must have RLS enabled");

    const projectB = await prisma.studentProject.create({
      data: { studentId: studentB.studentId!, title: "Private Project B" },
    });

    try {
      const crossReads = await prisma.$transaction(async (tx) => {
        await tx.$executeRawUnsafe("SET LOCAL ROLE authenticated");
        await tx.$executeRawUnsafe(`SELECT set_config('request.jwt.claim.sub', '${studentA.userId}', true)`);
        const otherStudent = await tx.$queryRawUnsafe<Array<unknown>>(
          `SELECT id FROM public.students WHERE id = '${studentB.studentId}'::uuid`
        );
        const otherProject = await tx.$queryRawUnsafe<Array<unknown>>(
          `SELECT id FROM public.student_projects WHERE id = '${projectB.id}'::uuid`
        );
        return { otherStudent: otherStudent.length, otherProject: otherProject.length };
      });
      assert.equal(crossReads.otherStudent, 0, "Student A must not read Student B via RLS");
      assert.equal(crossReads.otherProject, 0, "Student A must not read Student B project via RLS");

      let settingsMutBlocked = false;
      try {
        await prisma.$transaction(async (tx) => {
          await tx.$executeRawUnsafe("SET LOCAL ROLE authenticated");
          await tx.$executeRawUnsafe(`SELECT set_config('request.jwt.claim.sub', '${studentA.userId}', true)`);
          await tx.$executeRawUnsafe(
            `INSERT INTO public.settings (id, setting_key, setting_value_json) VALUES (gen_random_uuid(), 'rls_test_key', '{}'::jsonb)`
          );
        });
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : String(err);
        settingsMutBlocked = msg.includes("42501") || msg.toLowerCase().includes("row-level security") || msg.toLowerCase().includes("permission denied");
      }
      assert.equal(settingsMutBlocked, true, "Authenticated student must be blocked by RLS/grants from inserting into settings");
    } finally {
      await prisma.studentProject.deleteMany({ where: { id: projectB.id } });
    }
  });

  await t.test("Security Headers: Proxy attaches CSP, HSTS, X-Frame-Options, nosniff, and Referrer-Policy", async () => {
    const res = await proxy(new NextRequest("http://localhost:3000/"));
    assert.equal(res.headers.get("x-frame-options"), "SAMEORIGIN");
    assert.equal(res.headers.get("x-content-type-options"), "nosniff");
    assert.ok(res.headers.get("content-security-policy"));
    assert.ok(res.headers.get("strict-transport-security"));
    assert.ok(res.headers.get("referrer-policy"));
  });
});
