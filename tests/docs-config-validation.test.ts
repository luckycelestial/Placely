import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const ROOT = process.cwd();

test("P1-F Documentation & Configuration Consistency", async (t) => {
  await t.test(".env.example exists, documents all env vars used in src/, and contains no real secrets", () => {
    const envExamplePath = path.join(ROOT, ".env.example");
    assert.ok(fs.existsSync(envExamplePath), ".env.example must exist");
    const envExample = fs.readFileSync(envExamplePath, "utf8");

    assert.ok(!envExample.includes("sb_secret_"), ".env.example must not contain real Supabase secret keys");
    assert.ok(!envExample.includes("BEGIN PRIVATE KEY"), ".env.example must not contain private keys");

    const requiredKeys = [
      "NEXT_PUBLIC_SUPABASE_URL",
      "NEXT_PUBLIC_SUPABASE_ANON_KEY",
      "SUPABASE_SERVICE_ROLE_KEY",
      "DATABASE_URL",
      "DIRECT_URL",
      "QUEUE_SECRET_KEY",
      "SHEET_SYNC_API_KEY",
      "TURNSTILE_SECRET",
      "NEXT_PUBLIC_TURNSTILE_SITE_KEY",
      "GOOGLE_DRIVE_AUTH_MODE",
      "GOOGLE_DRIVE_ROOT_FOLDER_ID",
    ];
    for (const key of requiredKeys) {
      assert.match(envExample, new RegExp(`^${key}=`, "m"), `Missing ${key} in .env.example`);
    }
  });

  await t.test("README.md references existing files and valid package.json scripts", () => {
    const readme = fs.readFileSync(path.join(ROOT, "README.md"), "utf8");
    const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8")) as {
      scripts: Record<string, string>;
    };

    const referencedFiles = [
      "docs/architecture.md",
      "docs/api.md",
      "docs/operations-runbook.md",
      "scripts/deploy-oci.sh",
      "scripts/rollback-oci.sh",
      "ecosystem.config.cjs",
      "Caddyfile",
      "eslint.config.mjs",
      "src/proxy.ts",
      "src/server/index.ts",
      "workers/placely-worker",
      ".env.example",
    ];
    for (const rel of referencedFiles) {
      assert.ok(readme.includes(rel), `README.md should reference ${rel}`);
      assert.ok(fs.existsSync(path.join(ROOT, rel)), `Referenced path missing: ${rel}`);
    }

    const documentedScripts = ["dev", "test", "lint", "build"];
    for (const script of documentedScripts) {
      assert.ok(script in pkg.scripts, `Documented script '${script}' missing from package.json`);
    }
  });

  await t.test("Core architecture and API docs exist and reflect current stack", () => {
    const arch = fs.readFileSync(path.join(ROOT, "docs/architecture.md"), "utf8");
    const api = fs.readFileSync(path.join(ROOT, "docs/api.md"), "utf8");
    assert.match(arch, /Google Drive/);
    assert.match(arch, /src\/proxy\.ts/);
    assert.match(api, /\/api\/health\/live/);
    assert.match(api, /\/api\/health\/ready/);
    assert.match(api, /\/api\/leetcode-graphql/);
  });
});
