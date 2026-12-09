import { test, expect } from "@playwright/test";
import {
  createSyntheticUser,
  e2ePrisma,
  signInInBrowser,
  type SyntheticTestUser,
} from "./helpers/e2e-harness";

test.describe("E2E Student & State-Engine Lifecycle", () => {
  let student: SyntheticTestUser;
  let companyId: string;
  let eligibleDriveId: string;
  let ineligibleDriveId: string;

  test.beforeAll(async () => {
    student = await createSyntheticUser("student", { cgpa: 8.7, department: "CSE", year: 2027 });

    const company = await e2ePrisma.company.create({
      data: { name: `E2E TechCorp ${Date.now()}`, industry: "Software" },
    });
    companyId = company.id;

    const eligibleDrive = await e2ePrisma.jobDrive.create({
      data: {
        companyId,
        title: `E2E Eligible SDE ${Date.now()}`,
        roleTitle: "Software Engineer",
        driveType: "full-time",
        packageCtc: "14 LPA",
        status: "active",
        applicationStart: new Date(Date.now() - 86_400_000),
        applicationEnd: new Date(Date.now() + 7 * 86_400_000),
        eligibilityRules: {
          min_cgpa: 7.0,
          allowed_branches: ["CSE"],
          allowed_batches: [2027],
          max_active_arrears: 0,
        },
      },
    });
    eligibleDriveId = eligibleDrive.id;

    const ineligibleDrive = await e2ePrisma.jobDrive.create({
      data: {
        companyId,
        title: `E2E Ineligible Principal ${Date.now()}`,
        roleTitle: "Principal Engineer",
        driveType: "full-time",
        packageCtc: "30 LPA",
        status: "active",
        applicationStart: new Date(Date.now() - 86_400_000),
        applicationEnd: new Date(Date.now() + 7 * 86_400_000),
        eligibilityRules: {
          min_cgpa: 9.8,
          allowed_branches: ["CSE"],
          allowed_batches: [2027],
        },
      },
    });
    ineligibleDriveId = ineligibleDrive.id;
  });

  test.afterAll(async () => {
    if (student?.studentId) {
      await e2ePrisma.offer.deleteMany({ where: { studentId: student.studentId } });
      await e2ePrisma.application.deleteMany({ where: { studentId: student.studentId } });
    }
    if (eligibleDriveId) await e2ePrisma.jobDrive.deleteMany({ where: { id: eligibleDriveId } });
    if (ineligibleDriveId) await e2ePrisma.jobDrive.deleteMany({ where: { id: ineligibleDriveId } });
    if (companyId) await e2ePrisma.company.deleteMany({ where: { id: companyId } });
    await student?.cleanup();
  });

  test("Student browses drives, verifies eligibility, applies, and persists Application & Offer state", async ({ page }) => {
    await signInInBrowser(page, student);

    // 1. Navigate to Drives page and verify seeded drives render
    await page.goto("/drives");
    await expect(page.getByText(/Software Engineer/i).first()).toBeVisible();

    // 2. Apply via authenticated RPC (same cookie session) & verify DB persistence
    const applyRes = await page.request.post("/api/rpc", {
      data: {
        action: "applyToDrive",
        args: [student.studentId, eligibleDriveId],
        turnstileToken: "XXXX.DUMMY.TOKEN.XXXX",
      },
    });
    expect(applyRes.status()).toBe(200);

    const persistedApp = await e2ePrisma.application.findUnique({
      where: { studentId_driveId: { studentId: student.studentId!, driveId: eligibleDriveId } },
    });
    expect(persistedApp).not.toBeNull();
    expect(persistedApp?.status).toBe("Applied");

    // 3. Duplicate application is rejected with 409
    const dupRes = await page.request.post("/api/rpc", {
      data: {
        action: "applyToDrive",
        args: [student.studentId, eligibleDriveId],
        turnstileToken: "XXXX.DUMMY.TOKEN.XXXX",
      },
    });
    expect(dupRes.status()).toBe(409);

    // 4. Ineligible drive application is rejected with 403
    const ineligRes = await page.request.post("/api/rpc", {
      data: {
        action: "applyToDrive",
        args: [student.studentId, ineligibleDriveId],
        turnstileToken: "XXXX.DUMMY.TOKEN.XXXX",
      },
    });
    expect(ineligRes.status()).toBe(403);

    // 5. Advance application to Selection/Offered, issue an offer, accept via RPC, and verify DB consistency
    await e2ePrisma.application.update({
      where: { id: persistedApp!.id },
      data: { status: "Offered", currentStage: "selection" },
    });

    const offer = await e2ePrisma.offer.create({
      data: {
        studentId: student.studentId!,
        driveId: eligibleDriveId,
        applicationId: persistedApp!.id,
        companyId,
        roleTitle: "Software Engineer",
        packageCtc: 14.0,
        offerStatus: "issued",
        acceptanceStatus: "pending",
      },
    });

    await page.goto("/offers");
    await expect(page.getByText(/Software Engineer/i).first()).toBeVisible();

    const acceptRes = await page.request.post("/api/rpc", {
      data: { action: "acceptOffer", args: [student.studentId, eligibleDriveId] },
    });
    expect(acceptRes.status()).toBe(200);

    const [updatedOffer, updatedStudent] = await Promise.all([
      e2ePrisma.offer.findUnique({ where: { id: offer.id } }),
      e2ePrisma.student.findUnique({ where: { id: student.studentId! } }),
    ]);
    expect(updatedOffer?.acceptanceStatus).toBe("accepted");
    expect(updatedStudent?.placementStatus).toBe("placed");

    // 6. Visit profile, documents, and notifications pages without runtime crash
    for (const route of ["/profile", "/documents", "/notifications"]) {
      await page.goto(route);
      await expect(page).toHaveURL(new RegExp(route));
    }
  });
});
