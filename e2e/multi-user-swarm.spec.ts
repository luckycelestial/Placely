import { test, expect, type BrowserContext, type Page } from "@playwright/test";
import {
  createSyntheticUser,
  e2ePrisma,
  signInInBrowser,
  type SyntheticTestUser,
} from "./helpers/e2e-harness";

function attachGuards(page: Page, label: string, pageErrors: string[], serverErrors: string[]) {
  page.on("pageerror", (err) => {
    pageErrors.push(`[${label}] pageerror: ${err.message}`);
  });
  page.on("response", (res) => {
    if (res.status() >= 500) {
      serverErrors.push(`[${label}] ${res.status()} ${res.url()}`);
    }
  });
}

test.describe("Multi-User Concurrent Swarm E2E", () => {
  let admin: SyntheticTestUser;
  let staff: SyntheticTestUser;
  let student1: SyntheticTestUser;
  let student2: SyntheticTestUser;
  let student3: SyntheticTestUser;
  let companyId: string;
  let driveId: string;
  let createdFormId: string | null = null;

  test.beforeAll(async () => {
    [admin, staff, student1, student2, student3] = await Promise.all([
      createSyntheticUser("admin", { name: "Swarm Admin" }),
      createSyntheticUser("staff", { name: "Swarm Staff" }),
      createSyntheticUser("student", { name: "Swarm Student One", department: "CSE", year: 2027, cgpa: 8.8 }),
      createSyntheticUser("student", { name: "Swarm Student Two", department: "AI&DS", year: 2027, cgpa: 9.1 }),
      createSyntheticUser("student", { name: "Swarm Student Three", department: "CSE", year: 2027, cgpa: 8.4 }),
    ]);

    const company = await e2ePrisma.company.create({
      data: { name: `Swarm Corp ${Date.now()}`, industry: "Software" },
    });
    companyId = company.id;

    const drive = await e2ePrisma.jobDrive.create({
      data: {
        companyId,
        title: `Swarm SDE Drive ${Date.now()}`,
        roleTitle: "Software Engineer",
        driveType: "full-time",
        packageCtc: "16 LPA",
        status: "active",
        applicationStart: new Date(Date.now() - 86_400_000),
        applicationEnd: new Date(Date.now() + 7 * 86_400_000),
        eligibilityRules: {
          min_cgpa: 7.0,
          allowed_branches: ["CSE", "AI&DS"],
          allowed_batches: [2027],
          max_active_arrears: 0,
        },
      },
    });
    driveId = drive.id;
  });

  test.afterAll(async () => {
    if (createdFormId) {
      await e2ePrisma.formResponse.deleteMany({ where: { formId: createdFormId } });
      await e2ePrisma.placementForm.deleteMany({ where: { id: createdFormId } });
    }
    if (driveId) {
      await e2ePrisma.application.deleteMany({ where: { driveId } });
      await e2ePrisma.jobDrive.deleteMany({ where: { id: driveId } });
    }
    if (companyId) {
      await e2ePrisma.company.deleteMany({ where: { id: companyId } });
    }
    await Promise.all([
      student1?.cleanup(),
      student2?.cleanup(),
      student3?.cleanup(),
      staff?.cleanup(),
      admin?.cleanup(),
    ]);
  });

  test("5 authenticated users execute concurrent workflows without errors", async ({ browser }) => {
    const pageErrors: string[] = [];
    const serverErrors: string[] = [];
    const contexts: BrowserContext[] = [];

    try {
      const [adminCtx, staffCtx, s1Ctx, s2Ctx, s3Ctx] = await Promise.all([
        browser.newContext(),
        browser.newContext(),
        browser.newContext(),
        browser.newContext(),
        browser.newContext(),
      ]);
      contexts.push(adminCtx, staffCtx, s1Ctx, s2Ctx, s3Ctx);

      const [adminPage, staffPage, s1Page, s2Page, s3Page] = await Promise.all([
        adminCtx.newPage(),
        staffCtx.newPage(),
        s1Ctx.newPage(),
        s2Ctx.newPage(),
        s3Ctx.newPage(),
      ]);

      attachGuards(adminPage, "admin", pageErrors, serverErrors);
      attachGuards(staffPage, "staff", pageErrors, serverErrors);
      attachGuards(s1Page, "student1", pageErrors, serverErrors);
      attachGuards(s2Page, "student2", pageErrors, serverErrors);
      attachGuards(s3Page, "student3", pageErrors, serverErrors);

      await Promise.all([
        signInInBrowser(adminPage, admin),
        signInInBrowser(staffPage, staff),
        signInInBrowser(s1Page, student1),
        signInInBrowser(s2Page, student2),
        signInInBrowser(s3Page, student3),
      ]);

      // Admin creates & publishes a form before Student 3 opens /student/forms/[id]
      const createFormRes = await adminPage.request.post("/api/forms", {
        data: {
          title: `Swarm Feedback Form ${Date.now()}`,
          description: "Concurrent E2E test form",
          targetType: "ALL",
          questions: [
            {
              id: "q_city",
              type: "SHORT_TEXT",
              title: "Preferred City",
              required: true,
            },
          ],
        },
      });
      expect(createFormRes.ok()).toBeTruthy();
      const formJson = await createFormRes.json();
      createdFormId = formJson.data?.id ?? formJson.id;
      expect(createdFormId).toBeTruthy();

      const publishRes = await adminPage.request.post(`/api/forms/${createdFormId}/action`, {
        data: { action: "publish" },
      });
      expect(publishRes.ok()).toBeTruthy();

      // Run all 5 authenticated user journeys in parallel
      await Promise.all([
        // 1. Admin journey
        (async () => {
          await adminPage.goto("/admin/dashboard", { waitUntil: "domcontentloaded" });
          await expect(adminPage.locator("body")).toBeVisible();
          await adminPage.goto("/admin/students", { waitUntil: "domcontentloaded" });
          await expect(adminPage.getByText(/Students Directory/i)).toBeVisible();
          await adminPage.goto("/admin/forms", { waitUntil: "domcontentloaded" });
          await expect(adminPage.locator("body")).toBeVisible();
        })(),

        // 2. Staff journey
        (async () => {
          await staffPage.goto("/admin/drives", { waitUntil: "domcontentloaded" });
          await expect(staffPage.locator("body")).toBeVisible();
          await staffPage.goto("/admin/ats", { waitUntil: "domcontentloaded" });
          await expect(staffPage.locator("body")).toBeVisible();
          await staffPage.goto("/admin/leaderboard", { waitUntil: "domcontentloaded" });
          await expect(staffPage.locator("body")).toBeVisible();
        })(),

        // 3. Student 1: dashboard -> drives -> apply -> applications
        (async () => {
          await s1Page.goto("/dashboard", { waitUntil: "domcontentloaded" });
          await expect(s1Page.getByText(/Welcome back/i)).toBeVisible();
          await s1Page.goto("/drives", { waitUntil: "domcontentloaded" });
          await expect(s1Page.getByText(/Software Engineer/i).first()).toBeVisible();
          const applyRes = await s1Page.request.post("/api/rpc", {
            data: {
              action: "applyToDrive",
              args: [student1.studentId, driveId],
              turnstileToken: "XXXX.DUMMY.TOKEN.XXXX",
            },
          });
          expect(applyRes.status()).toBe(200);
          await s1Page.goto("/applications", { waitUntil: "domcontentloaded" });
          await expect(s1Page.getByText(/Software Engineer/i).first()).toBeVisible();
        })(),

        // 4. Student 2: profile -> progress -> leaderboard -> offers
        (async () => {
          await s2Page.goto("/profile", { waitUntil: "domcontentloaded" });
          await expect(s2Page.getByRole("heading", { name: "Swarm Student Two" })).toBeVisible();
          await s2Page.goto("/progress", { waitUntil: "domcontentloaded" });
          await expect(s2Page.locator("body")).toBeVisible();
          await s2Page.goto("/leaderboard", { waitUntil: "domcontentloaded" });
          await expect(s2Page.locator("body")).toBeVisible();
          await s2Page.goto("/offers", { waitUntil: "domcontentloaded" });
          await expect(s2Page.locator("body")).toBeVisible();
        })(),

        // 5. Student 3: forms -> open published form -> submit response
        (async () => {
          await s3Page.goto(`/student/forms/${createdFormId}`, { waitUntil: "domcontentloaded" });
          await expect(s3Page.getByText(/Preferred City/i)).toBeVisible();
          await s3Page.getByPlaceholder("Your answer").fill("Bengaluru");
          await s3Page.getByRole("button", { name: /Submit/i }).click();
          await expect(s3Page.getByText(/submitted|thank you|already submitted/i).first()).toBeVisible({
            timeout: 15_000,
          });
        })(),
      ]);

      expect(pageErrors, `Uncaught page errors:\n${pageErrors.join("\n")}`).toEqual([]);
      expect(serverErrors, `HTTP 5xx errors:\n${serverErrors.join("\n")}`).toEqual([]);
    } finally {
      await Promise.all(contexts.map((c) => c.close()));
    }
  });
});
