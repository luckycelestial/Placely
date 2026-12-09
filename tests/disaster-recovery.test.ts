import test from "node:test";
import assert from "node:assert/strict";
import dotenv from "dotenv";
import { prisma } from "../src/infrastructure/database/prisma";
import { claimPendingJobs } from "../src/infrastructure/queue";
import { getGoogleDriveConfig } from "../src/infrastructure/storage";

dotenv.config({ path: ".env.local" });
dotenv.config({ path: ".env" });

test("P2-D Disaster Recovery & Business Continuity Controls", async (t) => {
  await t.test("Interrupted running background job with expired 10m lease is recovered", async () => {
    const expiredStartedAt = new Date(1000);
    const job = await prisma.backgroundJob.create({
      data: {
        jobType: "SEND_DEADLINE_REMINDER",
        payload: { driveId: "00000000-0000-0000-0000-000000000000", hoursLeft: 12 },
        status: "running",
        attempts: 1,
        maxAttempts: 3,
        startedAt: expiredStartedAt,
        scheduledFor: expiredStartedAt,
      },
    });

    try {
      const claimed = await claimPendingJobs(1);
      const recovered = claimed.find((j) => j.id === job.id);
      const dbRow = await prisma.backgroundJob.findUnique({ where: { id: job.id } });
      assert.ok(
        recovered ||
          (dbRow &&
            (dbRow.attempts >= 2 ||
              (dbRow.status === "pending" && /Recovered after interrupted worker lease/i.test(dbRow.error || "")))),
        "Interrupted job with expired lease must be recovered"
      );
    } finally {
      await prisma.backgroundJob.deleteMany({ where: { id: job.id } });
    }
  });

  await t.test("Interrupted running job at maxAttempts transitions to failed without infinite loop", async () => {
    const expiredStartedAt = new Date(1000);
    const job = await prisma.backgroundJob.create({
      data: {
        jobType: "SEND_DEADLINE_REMINDER",
        payload: { driveId: "00000000-0000-0000-0000-000000000000", hoursLeft: 12 },
        status: "running",
        attempts: 3,
        maxAttempts: 3,
        startedAt: expiredStartedAt,
        scheduledFor: expiredStartedAt,
      },
    });

    try {
      await claimPendingJobs(1);
      const updated = await prisma.backgroundJob.findUnique({ where: { id: job.id } });
      assert.equal(updated?.status, "failed");
      assert.match(updated?.error || "", /max attempts/i);
    } finally {
      await prisma.backgroundJob.deleteMany({ where: { id: job.id } });
    }
  });

  await t.test("Google Drive storage defaults to 'trash' delete mode for 30-day recoverability", () => {
    const prevMode = process.env.GOOGLE_DRIVE_DELETE_MODE;
    const prevAuth = process.env.GOOGLE_DRIVE_AUTH_MODE;
    const prevRoot = process.env.GOOGLE_DRIVE_ROOT_FOLDER_ID;
    const prevEmail = process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL;
    const prevKey = process.env.GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY;

    delete process.env.GOOGLE_DRIVE_DELETE_MODE;
    process.env.GOOGLE_DRIVE_AUTH_MODE = "service_account";
    process.env.GOOGLE_DRIVE_ROOT_FOLDER_ID = "test-root-folder";
    process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL = "sa@example.iam.gserviceaccount.com";
    process.env.GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY = "test-key";

    try {
      const cfg = getGoogleDriveConfig();
      assert.equal(cfg.deleteMode, "trash");
    } finally {
      if (prevMode === undefined) delete process.env.GOOGLE_DRIVE_DELETE_MODE;
      else process.env.GOOGLE_DRIVE_DELETE_MODE = prevMode;
      if (prevAuth === undefined) delete process.env.GOOGLE_DRIVE_AUTH_MODE;
      else process.env.GOOGLE_DRIVE_AUTH_MODE = prevAuth;
      if (prevRoot === undefined) delete process.env.GOOGLE_DRIVE_ROOT_FOLDER_ID;
      else process.env.GOOGLE_DRIVE_ROOT_FOLDER_ID = prevRoot;
      if (prevEmail === undefined) delete process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL;
      else process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL = prevEmail;
      if (prevKey === undefined) delete process.env.GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY;
      else process.env.GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY = prevKey;
    }
  });
});
