import dotenv from "dotenv";
import { PrismaClient } from "@prisma/client";
import { createClient } from "@supabase/supabase-js";
import type { Page } from "@playwright/test";

dotenv.config({ path: ".env.local" });
dotenv.config({ path: ".env" });

export function assertLocalSafeEnvironment() {
  const dbUrl = process.env.DATABASE_URL || "";
  const supaUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || "";
  if (!dbUrl || !supaUrl) {
    throw new Error("E2E Safety Check Failed: DATABASE_URL and NEXT_PUBLIC_SUPABASE_URL must be set.");
  }
  const dbHost = new URL(dbUrl).hostname;
  const supaHost = new URL(supaUrl).hostname;
  const allowedHosts = new Set(["127.0.0.1", "localhost"]);
  if (!allowedHosts.has(dbHost) || !allowedHosts.has(supaHost)) {
    throw new Error(
      `E2E Safety Check Failed: Refusing to run destructive E2E setup against non-local host (db=${dbHost}, supabase=${supaHost}).`
    );
  }
}

assertLocalSafeEnvironment();

export const e2ePrisma = new PrismaClient();

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY!;
const anonKey =
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_DEFAULT_KEY ||
  "";

export const e2eAdminAuth = createClient(supabaseUrl, serviceRoleKey, {
  auth: { persistSession: false, autoRefreshToken: false },
});

export interface SyntheticTestUser {
  userId: string;
  studentId?: string;
  email: string;
  password: string;
  role: "student" | "staff" | "admin";
  accessToken: string;
  refreshToken: string;
  cleanup: () => Promise<void>;
}

export async function createSyntheticUser(
  role: "student" | "staff" | "admin",
  studentOverrides: Partial<{
    name: string;
    department: string;
    year: number;
    cgpa: number;
    activeArrears: number;
    skipConsent: boolean;
  }> = {}
): Promise<SyntheticTestUser> {
  assertLocalSafeEnvironment();
  const unique = `e2e_${role}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const email = `${unique}@placely.test`;
  const password = `TestPass!_${unique}`;
  const displayName = studentOverrides.name || `E2E ${role.toUpperCase()} ${unique.slice(-4)}`;

  const { data: created, error: createErr } = await e2eAdminAuth.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
  });
  if (createErr || !created.user) {
    throw new Error(`Failed to create E2E auth user: ${createErr?.message}`);
  }
  const userId = created.user.id;

  await e2ePrisma.user.create({
    data: {
      id: userId,
      email,
      name: displayName,
      role,
    },
  });

  let studentId: string | undefined;
  if (role === "student") {
    const student = await e2ePrisma.student.create({
      data: {
        userId,
        name: displayName,
        registerNumber: `E2EREG_${unique}`.toUpperCase(),
        department: studentOverrides.department ?? "CSE",
        year: studentOverrides.year ?? 2027,
        cgpa: studentOverrides.cgpa ?? 8.9,
        activeArrears: studentOverrides.activeArrears ?? 0,
      },
    });
    studentId = student.id;
    await e2ePrisma.studentProfile.create({
      data: {
        studentId: student.id,
        verificationStatus: "verified",
      },
    });
    if (!studentOverrides.skipConsent) {
      await e2ePrisma.userConsent.createMany({
        data: [
          { userId, policyType: "privacy_notice", policyVersion: "2026-12-09", consentCategory: "required", granted: true },
          { userId, policyType: "terms_of_service", policyVersion: "2026-12-09", consentCategory: "required", granted: true },
        ],
      });
    }
  }

  const client = createClient(supabaseUrl, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: signInData, error: signInErr } = await client.auth.signInWithPassword({
    email,
    password,
  });
  if (signInErr || !signInData.session?.access_token || !signInData.session?.refresh_token) {
    throw new Error(`Failed to sign in E2E user: ${signInErr?.message}`);
  }

  const cleanup = async () => {
    if (studentId) {
      await e2ePrisma.offer.deleteMany({ where: { studentId } });
      await e2ePrisma.application.deleteMany({ where: { studentId } });
      await e2ePrisma.studentDocument.deleteMany({ where: { studentId } });
      await e2ePrisma.studentProfile.deleteMany({ where: { studentId } });
      await e2ePrisma.student.deleteMany({ where: { id: studentId } });
    }
    await e2ePrisma.auditLog.deleteMany({ where: { actorUserId: userId } });
    await e2ePrisma.user.deleteMany({ where: { id: userId } });
    await e2eAdminAuth.auth.admin.deleteUser(userId);
  };

  return {
    userId,
    studentId,
    email,
    password,
    role,
    accessToken: signInData.session.access_token,
    refreshToken: signInData.session.refresh_token,
    cleanup,
  };
}

export async function signInInBrowser(page: Page, user: SyntheticTestUser) {
  const res = await page.request.post("/api/auth/session", {
    data: {
      access_token: user.accessToken,
      refresh_token: user.refreshToken,
      expires_in: 3600,
    },
  });
  if (!res.ok()) {
    throw new Error(`Failed to establish E2E session cookie: HTTP ${res.status()}`);
  }
  const target = user.role === "admin" || user.role === "staff" ? "/admin/dashboard" : "/dashboard";
  await page.goto(target);
  await page.waitForURL(new RegExp(target), { timeout: 20_000 });
}
