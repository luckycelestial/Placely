import dotenv from "dotenv";
import { PrismaClient } from "@prisma/client";
import { createClient } from "@supabase/supabase-js";

dotenv.config({ path: ".env.local" });
dotenv.config({ path: ".env" });

const TARGET_URL = process.env.LOAD_TARGET_URL || "http://127.0.0.1:3101";

function assertLocalOnly() {
  const dbUrl = new URL(process.env.DATABASE_URL || "");
  const supaUrl = new URL(process.env.NEXT_PUBLIC_SUPABASE_URL || "");
  const target = new URL(TARGET_URL);
  const allowed = new Set(["127.0.0.1", "localhost"]);
  if (!allowed.has(dbUrl.hostname) || !allowed.has(supaUrl.hostname) || !allowed.has(target.hostname)) {
    throw new Error(
      `Refusing to run load test against non-local host: db=${dbUrl.hostname}, supa=${supaUrl.hostname}, target=${target.hostname}`
    );
  }
}

assertLocalOnly();

const prisma = new PrismaClient();
const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY!;
const anonKey =
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_DEFAULT_KEY ||
  "";
const adminAuth = createClient(supabaseUrl, serviceKey, {
  auth: { persistSession: false, autoRefreshToken: false },
});

interface TestActor {
  userId: string;
  studentId?: string;
  token: string;
  role: "student" | "admin";
  cleanup: () => Promise<void>;
}

async function createActor(role: "student" | "admin", idx: number): Promise<TestActor> {
  const unique = `load_${role}_${idx}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const email = `${unique}@placely.test`;
  const password = `LoadPass!_${unique}`;

  const { data: created, error } = await adminAuth.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
  });
  if (error || !created.user) throw new Error(`Create user failed: ${error?.message}`);
  const userId = created.user.id;

  await prisma.user.create({ data: { id: userId, email, name: `Load ${role} ${idx}`, role } });

  let studentId: string | undefined;
  if (role === "student") {
    const s = await prisma.student.create({
      data: {
        userId,
        name: `Load Student ${idx}`,
        registerNumber: `LD_${unique}`.toUpperCase(),
        department: "CSE",
        year: 2027,
        cgpa: 8.8,
        activeArrears: 0,
      },
    });
    studentId = s.id;
  }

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
    role,
    cleanup: async () => {
      if (studentId) {
        await prisma.offer.deleteMany({ where: { studentId } });
        await prisma.application.deleteMany({ where: { studentId } });
        await prisma.student.deleteMany({ where: { id: studentId } });
      }
      await prisma.auditLog.deleteMany({ where: { actorUserId: userId } });
      await prisma.user.deleteMany({ where: { id: userId } });
      await adminAuth.auth.admin.deleteUser(userId);
    },
  };
}

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return Number(sorted[idx].toFixed(2));
}

async function runTier(params: {
  concurrency: number;
  durationMs: number;
  students: TestActor[];
  admin: TestActor;
}) {
  const latencies: number[] = [];
  const statusCounts: Record<number, number> = {};
  let errors = 0;
  const stopAt = Date.now() + params.durationMs;

  const worker = async (vuId: number) => {
    const ip = `198.51.${Math.floor(vuId / 250)}.${(vuId % 250) + 1}`;
    let step = 0;
    while (Date.now() < stopAt) {
      const student = params.students[vuId % params.students.length];
      const mod = step % 20;
      step += 1;

      const t0 = performance.now();
      try {
        let res: Response;
        if (mod < 6) {
          res = await fetch(`${TARGET_URL}/api/rpc`, {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${student.token}`,
              "x-forwarded-for": ip,
            },
            body: JSON.stringify({ action: "getDrives", args: [{ status: "active" }] }),
          });
        } else if (mod < 10) {
          res = await fetch(`${TARGET_URL}/api/rpc`, {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${student.token}`,
              "x-forwarded-for": ip,
            },
            body: JSON.stringify({ action: "getStudentApplications", args: [student.studentId] }),
          });
        } else if (mod < 13) {
          res = await fetch(`${TARGET_URL}/api/rpc`, {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${student.token}`,
              "x-forwarded-for": ip,
            },
            body: JSON.stringify({ action: "getLeaderboardData", args: [{ limit: 50, offset: 0 }] }),
          });
        } else if (mod < 16) {
          res = await fetch(`${TARGET_URL}/api/rpc`, {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${student.token}`,
              "x-forwarded-for": ip,
            },
            body: JSON.stringify({ action: "getNotices", args: [20] }),
          });
        } else if (mod < 18) {
          res = await fetch(`${TARGET_URL}/api/rpc`, {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${params.admin.token}`,
              "x-forwarded-for": ip,
            },
            body: JSON.stringify({ action: "getStudents", args: [{ page: 1, pageSize: 25 }] }),
          });
        } else {
          res = await fetch(`${TARGET_URL}/api/health/ready`, {
            headers: { "x-forwarded-for": ip },
          });
        }

        await res.arrayBuffer();
        statusCounts[res.status] = (statusCounts[res.status] || 0) + 1;
        if (res.status >= 500) errors += 1;
      } catch {
        errors += 1;
      } finally {
        latencies.push(performance.now() - t0);
      }
    }
  };

  const tStart = performance.now();
  await Promise.all(Array.from({ length: params.concurrency }, (_, i) => worker(i)));
  const totalSec = (performance.now() - tStart) / 1000;
  const dbConn = await prisma.$queryRaw<Array<{ cnt: number }>>`
    SELECT count(*)::int AS cnt FROM pg_stat_activity WHERE datname = current_database()
  `;

  latencies.sort((a, b) => a - b);
  const totalReq = latencies.length;
  const rps = Number((totalReq / totalSec).toFixed(2));
  const errorRate = totalReq > 0 ? Number(((errors / totalReq) * 100).toFixed(2)) : 0;

  return {
    concurrency: params.concurrency,
    totalReq,
    rps,
    p50Ms: percentile(latencies, 50),
    p95Ms: percentile(latencies, 95),
    p99Ms: percentile(latencies, 99),
    errors5xx: errors,
    errorRatePct: errorRate,
    statusCounts,
    dbConnections: dbConn[0]?.cnt ?? 0,
  };
}

async function main() {
  const students: TestActor[] = [];
  let admin: TestActor | null = null;
  let companyId = "";
  let driveAId = "";
  let driveBId = "";

  try {
    console.log(`[LoadTest] Preparing synthetic users & drives against ${TARGET_URL}...`);
    admin = await createActor("admin", 0);
    for (let i = 0; i < 5; i++) {
      students.push(await createActor("student", i));
    }

    const company = await prisma.company.create({ data: { name: `LoadTestCo_${Date.now()}` } });
    companyId = company.id;

    const dA = await prisma.jobDrive.create({
      data: {
        companyId,
        title: `Load Drive A ${Date.now()}`,
        roleTitle: "SDE-1",
        driveType: "full-time",
        packageCtc: "12 LPA",
        status: "active",
        applicationStart: new Date(Date.now() - 86_400_000),
        applicationEnd: new Date(Date.now() + 7 * 86_400_000),
        eligibilityRules: { min_cgpa: 7.0, allowed_branches: ["CSE"], allowed_batches: [2027] },
      },
    });
    driveAId = dA.id;

    const dB = await prisma.jobDrive.create({
      data: {
        companyId,
        title: `Load Drive B ${Date.now()}`,
        roleTitle: "SDE-2",
        driveType: "full-time",
        packageCtc: "14 LPA",
        status: "active",
        applicationStart: new Date(Date.now() - 86_400_000),
        applicationEnd: new Date(Date.now() + 7 * 86_400_000),
        eligibilityRules: { min_cgpa: 7.0, allowed_branches: ["CSE"], allowed_batches: [2027] },
      },
    });
    driveBId = dB.id;

    // Progressive Load Tiers: 5 -> 10 -> 25 -> 50 -> 100
    const tiers = [5, 10, 25, 50, 100];
    const results = [];
    for (const c of tiers) {
      const tierRes = await runTier({
        concurrency: c,
        durationMs: 4_000,
        students,
        admin,
      });
      results.push(tierRes);
      console.log(`[Tier ${c} VUs]`, JSON.stringify(tierRes));
      if (tierRes.errorRatePct > 10 || tierRes.dbConnections > 85) {
        console.warn(`[LoadTest] Stopping progressive load early at ${c} VUs due to safety threshold.`);
        break;
      }
    }

    // Write-Concurrency Correctness: 10 simultaneous applyToDrive for same student
    const targetStudent = students[0];
    const applyBurst = await Promise.all(
      Array.from({ length: 10 }, (_, i) =>
        fetch(`${TARGET_URL}/api/rpc`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${targetStudent.token}`,
            "x-forwarded-for": `198.51.200.${i + 1}`,
          },
          body: JSON.stringify({
            action: "applyToDrive",
            args: [targetStudent.studentId, driveAId],
            turnstileToken: "XXXX.DUMMY.TOKEN.XXXX",
          }),
        }).then((r) => r.status)
      )
    );
    const appRows = await prisma.application.count({
      where: { studentId: targetStudent.studentId, driveId: driveAId },
    });
    console.log("[Write Concurrency: Duplicate Apply]", { statuses: applyBurst, persistedRows: appRows });

    // Write-Concurrency Correctness: 2 offers for 1 student (maxOffersAllowed=1), 10 simultaneous acceptOffer
    const appA = await prisma.application.findUniqueOrThrow({
      where: { studentId_driveId: { studentId: targetStudent.studentId!, driveId: driveAId } },
    });
    await prisma.application.update({
      where: { id: appA.id },
      data: { status: "Offered", currentStage: "selection" },
    });
    const appB = await prisma.application.create({
      data: {
        studentId: targetStudent.studentId!,
        driveId: driveBId,
        status: "Offered",
        currentStage: "selection",
      },
    });
    await prisma.offer.createMany({
      data: [
        {
          studentId: targetStudent.studentId!,
          driveId: driveAId,
          applicationId: appA.id,
          companyId,
          roleTitle: "SDE-1",
          packageCtc: 12.0,
          offerStatus: "issued",
          acceptanceStatus: "pending",
        },
        {
          studentId: targetStudent.studentId!,
          driveId: driveBId,
          applicationId: appB.id,
          companyId,
          roleTitle: "SDE-2",
          packageCtc: 14.0,
          offerStatus: "issued",
          acceptanceStatus: "pending",
        },
      ],
    });

    const offerBurst = await Promise.all(
      Array.from({ length: 10 }, (_, i) =>
        fetch(`${TARGET_URL}/api/rpc`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${targetStudent.token}`,
            "x-forwarded-for": `198.51.201.${i + 1}`,
          },
          body: JSON.stringify({
            action: "acceptOffer",
            args: [targetStudent.studentId, i % 2 === 0 ? driveAId : driveBId],
          }),
        }).then((r) => r.status)
      )
    );
    const acceptedCount = await prisma.offer.count({
      where: { studentId: targetStudent.studentId, acceptanceStatus: "accepted" },
    });
    const updatedStudent = await prisma.student.findUnique({ where: { id: targetStudent.studentId! } });
    console.log("[Write Concurrency: Concurrent Offer Acceptance]", {
      statuses: offerBurst,
      acceptedCount,
      placementStatus: updatedStudent?.placementStatus,
    });
  } finally {
    if (driveAId) await prisma.jobDrive.deleteMany({ where: { id: driveAId } });
    if (driveBId) await prisma.jobDrive.deleteMany({ where: { id: driveBId } });
    if (companyId) await prisma.company.deleteMany({ where: { id: companyId } });
    for (const s of students) await s.cleanup();
    if (admin) await admin.cleanup();
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
