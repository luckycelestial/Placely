import test from "node:test";
import assert from "node:assert/strict";
import dotenv from "dotenv";
import { GET as liveHandler } from "../src/app/api/health/live/route";
import { GET as readyHandler } from "../src/app/api/health/ready/route";
import { prisma } from "../src/infrastructure/database/prisma";
import { runJobProcessingCycle } from "../src/infrastructure/queue";
import {
  extractCorrelationId,
  logStructured,
  sanitizeErrorForLog,
  sanitizeLogValue,
} from "../src/shared/observability/logger";
import {
  getOperationalMetricsSnapshot,
  recordJobCycleMetric,
  recordRequestMetric,
} from "../src/shared/observability/metrics";

dotenv.config({ path: ".env.local" });
dotenv.config({ path: ".env" });

test("P1-C Production Monitoring, Observability & Operational Reliability", async (t) => {
  await t.test("GET /api/health/live returns 200 without DB dependency", async () => {
    const res = await liveHandler();
    assert.equal(res.status, 200);
    assert.match(res.headers.get("cache-control") || "", /no-store/i);
    const body = await res.json();
    assert.equal(body.status, "alive");
    assert.equal(body.service, "placely");
    assert.equal(typeof body.uptimeSeconds, "number");
  });

  await t.test("GET /api/health/ready returns 200 when PostgreSQL is reachable and exposes no secrets", async () => {
    const res = await readyHandler(
      new Request("http://localhost:3000/api/health/ready", {
        headers: { "x-forwarded-for": "198.51.100.50" },
      })
    );
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.status, "ready");
    assert.equal(body.checks.database, "ok");
    assert.equal(typeof body.dbLatencyMs, "number");
    const serialized = JSON.stringify(body);
    assert.ok(!serialized.includes("postgres://") && !serialized.includes("postgresql://"));
  });

  await t.test("GET /api/health/ready returns 503 when database is unavailable", async () => {
    const originalQueryRaw = prisma.$queryRaw.bind(prisma);
    (prisma as unknown as { $queryRaw: () => Promise<never> }).$queryRaw = async () => {
      throw new Error("ECONNREFUSED postgresql://postgres:secret@db:5432/postgres");
    };

    try {
      const res = await readyHandler(
        new Request("http://localhost:3000/api/health/ready", {
          headers: { "x-forwarded-for": "198.51.100.51" },
        })
      );
      assert.equal(res.status, 503);
      const body = await res.json();
      assert.equal(body.status, "not_ready");
      assert.equal(body.checks.database, "unavailable");
      assert.ok(!JSON.stringify(body).includes("secret"));
    } finally {
      (prisma as unknown as { $queryRaw: typeof originalQueryRaw }).$queryRaw = originalQueryRaw;
    }
  });

  await t.test("Structured log sanitization redacts tokens, cookies, passwords, and PII keys", () => {
    const sanitized = sanitizeLogValue({
      action: "login",
      password: "MySecretPassword",
      access_token: "abc",
      refresh_token: "def",
      cookie: "placely-access-token=xyz",
      email: "student@college.edu",
      nested: {
        note: "Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjMifQ.signature123",
      },
    }) as Record<string, unknown>;

    assert.equal(sanitized.action, "login");
    assert.equal(sanitized.password, "[REDACTED]");
    assert.equal(sanitized.access_token, "[REDACTED]");
    assert.equal(sanitized.refresh_token, "[REDACTED]");
    assert.equal(sanitized.cookie, "[REDACTED]");
    assert.equal(sanitized.email, "[REDACTED]");
    assert.match(String((sanitized.nested as Record<string, unknown>).note), /\[REDACTED_TOKEN\]/);

    const errSanitized = sanitizeErrorForLog(
      new Error("Auth failed for Bearer eyJhbGciOiJIUzI1NiJ9.eyJhIjoxfQ.sig123")
    );
    assert.ok(!errSanitized.message.includes("eyJhbGciOiJIUzI1NiJ9"));

    // Should never throw even with circular objects
    const circular: Record<string, unknown> = {};
    circular.self = circular;
    logStructured({
      severity: "info",
      operation: "test.logger",
      correlationId: extractCorrelationId(),
      meta: circular,
    });
  });

  await t.test("Operational metrics snapshot tracks request latency percentiles, errors, and job cycles", () => {
    recordRequestMetric({ endpoint: "rpc:testOp", durationMs: 12.5, statusCode: 200 });
    recordRequestMetric({ endpoint: "rpc:testOp", durationMs: 45.0, statusCode: 500 });
    recordJobCycleMetric({ processed: 2, succeeded: 2, failed: 0 });

    const snap = getOperationalMetricsSnapshot();
    assert.ok(snap.requests.total >= 2);
    assert.ok(snap.requests.error5xx >= 1);
    assert.ok(snap.requests.latencyMs.p95 >= snap.requests.latencyMs.p50);
    assert.ok(snap.process.rssMb > 0);
    assert.ok(snap.jobs.cyclesRun >= 1);
  });

  await t.test("runJobProcessingCycle prevents overlapping execution in the same process", async () => {
    const [r1, r2] = await Promise.all([
      runJobProcessingCycle(5),
      runJobProcessingCycle(5),
    ]);
    const skipped = [r1, r2].filter((r) => "skipped" in r && r.skipped === true);
    assert.equal(skipped.length, 1);
  });
});
