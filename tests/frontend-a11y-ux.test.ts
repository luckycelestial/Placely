import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { ADMIN_NAV_ITEMS, STUDENT_NAV_ITEMS } from "../src/shared/components/navigation/nav-config";

const ROOT = process.cwd();

function readSrc(relPath: string): string {
  return fs.readFileSync(path.join(ROOT, relPath), "utf8");
}

test("P1-D Frontend Reliability, Accessibility & UX Consistency", async (t) => {
  await t.test("globals.css includes focus-visible indicators and prefers-reduced-motion", () => {
    const css = readSrc("src/app/globals.css");
    assert.match(css, /:focus-visible\s*\{/);
    assert.match(css, /@media\s*\(prefers-reduced-motion:\s*reduce\)/);
  });

  await t.test("AppShell provides accessible skip-to-content link and main landmark", () => {
    const shell = readSrc("src/shared/components/layout/app-shell.tsx");
    assert.match(shell, /href="#main-content"/);
    assert.match(shell, /id="main-content"/);
  });

  await t.test("Login page and AppSidebar have no dead placeholder buttons", () => {
    const login = readSrc("src/app/page.tsx");
    assert.match(login, /Enterprise SSO/);
    assert.match(login, /Help Center/);
    // Both footer buttons must have onClick handlers and type="button"
    const ssoIdx = login.indexOf("Enterprise SSO");
    const helpIdx = login.indexOf("Help Center");
    assert.ok(ssoIdx > 0 && helpIdx > 0);
    assert.match(login.slice(Math.max(0, ssoIdx - 500), ssoIdx), /onClick=/);
    assert.match(login.slice(Math.max(0, helpIdx - 500), helpIdx), /onClick=/);

    const sidebar = readSrc("src/shared/components/navigation/app-sidebar.tsx");
    assert.ok(!sidebar.includes(">\n                Open Support\n              </button>"));
    assert.match(sidebar, /href="\/settings"/);
  });

  await t.test("Student settings page uses interactive buttons and wires Sign Out", () => {
    const settings = readSrc("src/app/(student)/settings/page.tsx");
    assert.match(settings, /signOutSession/);
    assert.match(settings, /<button[\s\S]*type="button"/);
    assert.match(settings, /router\.push\("\/profile"\)/);
    assert.match(settings, /router\.push\("\/notifications"\)/);
  });

  await t.test("SearchableSelect supports ARIA listbox semantics and Escape dismissal", () => {
    const select = readSrc("src/shared/components/ui/SearchableSelect.tsx");
    assert.match(select, /aria-haspopup="listbox"/);
    assert.match(select, /aria-expanded=\{isDropdownOpen\}/);
    assert.match(select, /role="listbox"/);
    assert.match(select, /role="option"/);
    assert.match(select, /aria-selected=/);
    assert.match(select, /event\.key === "Escape"/);
  });

  await t.test("CompanyDialog implements modal ARIA semantics, Escape close, and double-submit guard", () => {
    const dialog = readSrc("src/modules/placements/components/admin/company-dialog.tsx");
    assert.match(dialog, /role="dialog"/);
    assert.match(dialog, /aria-modal="true"/);
    assert.match(dialog, /aria-labelledby="company-dialog-title"/);
    assert.match(dialog, /aria-label="Close modal"/);
    assert.match(dialog, /e\.key === "Escape"/);
    assert.match(dialog, /if \(loading\) return;/);
  });

  await t.test("All student and admin navigation routes resolve to existing App Router pages", () => {
    for (const item of STUDENT_NAV_ITEMS) {
      const pagePath = path.join(ROOT, "src/app/(student)", item.href.replace(/^\//, ""), "page.tsx");
      assert.ok(fs.existsSync(pagePath), `Missing student route page for ${item.href}`);
    }
    for (const item of ADMIN_NAV_ITEMS) {
      const pagePath = path.join(ROOT, "src/app", item.href.replace(/^\//, ""), "page.tsx");
      assert.ok(fs.existsSync(pagePath), `Missing admin route page for ${item.href}`);
    }
  });
});
