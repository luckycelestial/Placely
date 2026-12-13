import { test, expect } from "@playwright/test";
import { createSyntheticUser, signInInBrowser, e2ePrisma, type SyntheticTestUser } from "./helpers/e2e-harness";

test.describe("E2E P0-E Privacy, Terms, Consent, Export & Erasure", () => {
  let student: SyntheticTestUser;
  let admin: SyntheticTestUser;

  test.beforeAll(async () => {
    student = await createSyntheticUser("student", { skipConsent: true });
    admin = await createSyntheticUser("admin");
  });

  test.afterAll(async () => {
    if (student?.userId) {
      await e2ePrisma.erasureRequest.deleteMany({ where: { userId: student.userId } }).catch(() => {});
      await e2ePrisma.userConsent.deleteMany({ where: { userId: student.userId } }).catch(() => {});
    }
    await student?.cleanup();
    await admin?.cleanup();
  });

  test("Public /privacy and /terms pages render policy versions without authentication", async ({ page }) => {
    await page.goto("/privacy");
    await expect(page.getByRole("heading", { name: /placely privacy policy/i })).toBeVisible();
    await expect(page.getByText(/Policy Version: 2026-12-09/i)).toBeVisible();

    await page.goto("/terms");
    await expect(page.getByRole("heading", { name: /placely terms of service/i })).toBeVisible();
    await expect(page.getByText(/Terms Version: 2026-12-09/i)).toBeVisible();
  });

  test("Student records consent, downloads JSON export, and submits erasure request reviewed by Admin", async ({
    page,
  }) => {
    await signInInBrowser(page, student);
    await page.goto("/settings");

    await expect(page.getByText(/Privacy, Consent & Data Lifecycle/i)).toBeVisible();

    // Accept Privacy Policy & Terms of Service explicitly
    await expect(page.getByText(/Pending Acknowledgement/i)).toHaveCount(2);
    await page.getByRole("button", { name: /accept privacy policy/i }).click();
    await expect(page.getByText(/Pending Acknowledgement/i)).toHaveCount(1);

    await page.getByRole("button", { name: /accept terms/i }).click();
    await expect(page.getByText(/Pending Acknowledgement/i)).toHaveCount(0);

    // Trigger JSON export download
    const [download] = await Promise.all([
      page.waitForEvent("download"),
      page.getByRole("button", { name: /download json/i }).click(),
    ]);
    expect(download.suggestedFilename()).toMatch(/^placely-personal-data-\d{4}-\d{2}-\d{2}\.json$/);

    // Submit erasure request via custom confirmation modal
    await page.getByPlaceholder(/graduated/i).fill("E2E graduation erasure test");
    await page.getByRole("button", { name: /submit erasure request/i }).click();
    await expect(page.getByRole("dialog", { name: /confirm erasure request/i })).toBeVisible();
    await page.getByRole("button", { name: /confirm request/i }).click();
    await expect(page.getByText(/Active Request Status: PENDING/i)).toBeVisible();

    // Admin reviews the erasure request in /admin/settings -> Privacy & Erasure
    await signInInBrowser(page, admin);
    await page.goto("/admin/settings");
    await page.getByRole("button", { name: /privacy & erasure/i }).click();
    await expect(page.getByRole("heading", { name: /privacy & erasure requests/i })).toBeVisible();

    const row = page.locator("div", { hasText: "E2E graduation erasure test" }).filter({ has: page.getByRole("button", { name: /^review$/i }) }).first();
    await expect(row).toBeVisible();
    await row.getByRole("button", { name: /^review$/i }).click();
    await expect(page.getByRole("dialog", { name: /review erasure request/i })).toBeVisible();
    await page.getByRole("button", { name: /save decision/i }).click();
    await expect(page.locator("span", { hasText: /^under review$/i }).first()).toBeVisible();
  });
});
