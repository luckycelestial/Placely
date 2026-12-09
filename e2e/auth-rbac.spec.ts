import { test, expect } from "@playwright/test";
import { createSyntheticUser, signInInBrowser, type SyntheticTestUser } from "./helpers/e2e-harness";

test.describe("E2E Authentication & RBAC Journeys", () => {
  let student: SyntheticTestUser;
  let staff: SyntheticTestUser;
  let admin: SyntheticTestUser;

  test.beforeAll(async () => {
    student = await createSyntheticUser("student");
    staff = await createSyntheticUser("staff");
    admin = await createSyntheticUser("admin");
  });

  test.afterAll(async () => {
    await student?.cleanup();
    await staff?.cleanup();
    await admin?.cleanup();
  });

  test("Unauthenticated users are redirected away from protected portals", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("button", { name: /continue with google/i })).toBeVisible();

    await page.goto("/dashboard");
    await page.waitForURL((url) => url.pathname === "/");

    await page.goto("/admin/dashboard");
    await page.waitForURL((url) => url.pathname === "/");
  });

  test("Student logs in, cannot access /admin/dashboard, and can sign out from Settings", async ({ page }) => {
    await signInInBrowser(page, student);
    await expect(page).toHaveURL(/\/dashboard/);

    // Attempting to visit admin portal redirects student away
    await page.goto("/admin/dashboard");
    await page.waitForURL((url) => url.pathname === "/");

    // Re-enter student settings and sign out
    await signInInBrowser(page, student);
    await page.goto("/settings");
    await expect(page.getByRole("heading", { name: /system settings/i })).toBeVisible();
    await page.getByRole("button", { name: /sign out safely revoke/i }).click();
    await page.waitForURL((url) => url.pathname === "/");

    // Session cookie should now be cleared
    const sessionRes = await page.request.get("/api/auth/session");
    expect(sessionRes.status()).toBe(401);
  });

  test("Staff and Admin users authenticate into /admin/dashboard", async ({ page }) => {
    await signInInBrowser(page, staff);
    await expect(page).toHaveURL(/\/admin\/dashboard/);

    await signInInBrowser(page, admin);
    await expect(page).toHaveURL(/\/admin\/dashboard/);
    const sessionRes = await page.request.get("/api/auth/session");
    expect(sessionRes.status()).toBe(200);
    const profile = await sessionRes.json();
    expect(profile.role).toBe("admin");
  });
});
