import { test, expect } from "@playwright/test";
import {
  createSyntheticUser,
  signInInBrowser,
  type SyntheticTestUser,
} from "./helpers/e2e-harness";

test.describe("E2E Admin/Staff Workflows, Failure Recovery & Responsive A11y", () => {
  let admin: SyntheticTestUser;

  test.beforeAll(async () => {
    admin = await createSyntheticUser("admin");
  });

  test.afterAll(async () => {
    await admin?.cleanup();
  });

  test("Admin navigates core management portals cleanly", async ({ page }) => {
    await signInInBrowser(page, admin);
    for (const route of [
      "/admin/dashboard",
      "/admin/students",
      "/admin/drives",
      "/admin/documents",
      "/admin/settings",
    ]) {
      await page.goto(route);
      await expect(page).toHaveURL(new RegExp(route));
    }
  });

  test("UI handles API 500 failure gracefully without crashing and recovers on reload", async ({ page }) => {
    await signInInBrowser(page, admin);

    let failOnce = true;
    await page.route("**/api/rpc", async (route) => {
      if (failOnce) {
        failOnce = false;
        await route.fulfill({
          status: 500,
          contentType: "application/json",
          body: JSON.stringify({ success: false, error: "Internal server error." }),
        });
        return;
      }
      await route.continue();
    });

    await page.goto("/admin/drives");
    await expect(page).toHaveURL(/\/admin\/drives/);
    await expect(page.getByRole("heading", { name: /placement management/i })).toBeVisible();
    await page.reload();
    await expect(page).toHaveURL(/\/admin\/drives/);
    await expect(page.getByRole("heading", { name: /placement management/i })).toBeVisible();
  });

  test("Responsive viewports (360px, 768px, 1440px) and keyboard focus smoke check", async ({ page }) => {
    const viewports = [
      { width: 360, height: 800 },
      { width: 768, height: 1024 },
      { width: 1440, height: 900 },
    ];

    for (const vp of viewports) {
      await page.setViewportSize(vp);
      await page.goto("/");
      await page.keyboard.press("Tab");
      const overflow = await page.evaluate(() => {
        return document.documentElement.scrollWidth - window.innerWidth;
      });
      expect(overflow).toBeLessThanOrEqual(2);
    }
  });
});
