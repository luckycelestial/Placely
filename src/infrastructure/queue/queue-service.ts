import "server-only";
import { after } from "next/server";
import type { BackgroundJob, Prisma } from "@prisma/client";
import { prisma } from "@/infrastructure/database/prisma";
import { logStructured, sanitizeErrorForLog } from "@/shared/observability/logger";
import { recordJobCycleMetric } from "@/shared/observability/metrics";

function mapJobToSnake(job: BackgroundJob) {
  return {
    id: job.id,
    job_type: job.jobType,
    payload: job.payload as Record<string, any>,
    status: job.status,
    attempts: job.attempts,
    max_attempts: job.maxAttempts,
    error: job.error,
    scheduled_for: job.scheduledFor.toISOString(),
    started_at: job.startedAt ? job.startedAt.toISOString() : null,
    completed_at: job.completedAt ? job.completedAt.toISOString() : null,
    created_at: job.createdAt.toISOString(),
    updated_at: job.updatedAt.toISOString(),
  };
}

export type BackgroundJobType =
  | "SEND_BROADCAST_NOTICE"
  | "SEND_APPLICATION_NOTIFICATION"
  | "IMPORT_STUDENT_BATCH"
  | "DRIVE_DEADLINE_SYNC"
  | "SEND_DEADLINE_REMINDER"
  | "EVALUATE_ELIGIBILITY_SHORTLIST"
  | "DISPATCH_WEBHOOK"
  | "SYNC_EXTERNAL_SHEETS";

export interface BackgroundJobPayloads {
  SEND_BROADCAST_NOTICE: {
    noticeId: string;
    title: string;
    content: string;
    targetDepartment?: string | null;
    targetYear?: number | null;
  };
  SEND_APPLICATION_NOTIFICATION: {
    applicationIds: string[];
    stageName: string;
    status: string;
  };
  IMPORT_STUDENT_BATCH: {
    batchId: string;
    records: Array<Record<string, unknown>>;
  };
  DRIVE_DEADLINE_SYNC: {
    triggeredBy?: string;
  };
  SEND_DEADLINE_REMINDER: {
    driveId: string;
    hoursLeft?: number;
  };
  EVALUATE_ELIGIBILITY_SHORTLIST: {
    driveId: string;
  };
  DISPATCH_WEBHOOK: {
    url: string;
    event: string;
    data: Record<string, unknown>;
  };
  SYNC_EXTERNAL_SHEETS: {
    sheetId?: string;
  };
}

export interface EnqueueOptions {
  scheduledFor?: Date;
  maxAttempts?: number;
}

export type JobHandler<T extends BackgroundJobType = BackgroundJobType> = (
  payload: BackgroundJobPayloads[T]
) => Promise<void>;

const customJobHandlers = new Map<BackgroundJobType, JobHandler<any>>();

/**
 * Registers a domain-level handler for a background job type without
 * introducing static downward dependencies from infrastructure into modules.
 */
export function registerJobHandler<T extends BackgroundJobType>(
  jobType: T,
  handler: JobHandler<T>
): void {
  customJobHandlers.set(jobType, handler);
}

/**
 * Enqueue a new background job into the PostgreSQL background_jobs table.
 * Immediately notifies the background worker via asynchronous fetch.
 */
export async function enqueueJob<T extends BackgroundJobType>(
  jobType: T,
  payload: BackgroundJobPayloads[T],
  options?: EnqueueOptions
) {
  const scheduledFor = options?.scheduledFor || new Date();
  const maxAttempts = options?.maxAttempts ?? 3;

  try {
    const created = await prisma.backgroundJob.create({
      data: {
        jobType,
        payload: payload as Prisma.InputJsonValue,
        status: "pending",
        attempts: 0,
        maxAttempts,
        scheduledFor,
      },
    });

    triggerAsyncWorkerWakeup();

    return mapJobToSnake(created);
  } catch (error: unknown) {
    console.error(`[Queue Error] Failed to enqueue job ${jobType}:`, error);
    const msg = error instanceof Error ? error.message : String(error);
    throw new Error(`Failed to enqueue background job: ${msg}`);
  }
}

/**
 * Non-blocking trigger to wake up the Cloudflare Worker or local background processor.
 * Uses Next.js `after()` when inside a request scope so serverless runtimes (e.g. Vercel)
 * keep the function alive until the wakeup request completes, with a direct-fetch fallback
 * outside request scopes. The 15-minute Worker cron remains the durable fallback.
 */
function triggerAsyncWorkerWakeup() {
  const workerUrl =
    process.env.CLOUDFLARE_WORKER_URL ||
    (process.env.NODE_ENV !== "production" ? "http://127.0.0.1:3000/api/cron/process-jobs" : undefined);
  const secretKey = process.env.QUEUE_SECRET_KEY;

  if (!workerUrl || !secretKey) {
    return;
  }

  const dispatchWakeup = () =>
    fetch(workerUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${secretKey}`,
      },
      body: JSON.stringify({ trigger: "job_enqueued", timestamp: Date.now() }),
      signal: AbortSignal.timeout(4000),
    }).catch((err) => {
      console.log(`[Queue Wakeup]: Worker notified (${err?.message || "async dispatched"})`);
    });

  try {
    after(dispatchWakeup);
  } catch {
    void dispatchWakeup();
  }
}

/**
 * Fetch and lock pending jobs ready to be processed.
 */
export async function claimPendingJobs(limit: number = 10) {
  const safeLimit = Math.max(1, Math.min(100, Math.floor(limit)));
  const now = new Date();
  const staleLeaseCutoff = new Date(now.getTime() - 10 * 60 * 1000);

  // Atomically recover interrupted running jobs whose 10-minute lease has expired
  await prisma.$executeRaw`
    UPDATE public.background_jobs
    SET status = CASE WHEN attempts >= max_attempts THEN 'failed' ELSE 'pending' END,
        error = CASE
          WHEN attempts >= max_attempts THEN 'Job exceeded max attempts after worker lease expiration.'
          ELSE 'Recovered after interrupted worker lease.'
        END,
        scheduled_for = ${now},
        updated_at = ${now}
    WHERE status = 'running'
      AND started_at < ${staleLeaseCutoff}
  `;

  // Atomically claim due jobs using PostgreSQL FOR UPDATE SKIP LOCKED
  const claimedRows = await prisma.$queryRaw<Array<{
    id: string;
    job_type: string;
    payload: Prisma.JsonValue;
    status: string;
    attempts: number;
    max_attempts: number;
    error: string | null;
    scheduled_for: Date;
    started_at: Date | null;
    completed_at: Date | null;
    created_at: Date;
    updated_at: Date;
  }>>`
    WITH next_jobs AS (
      SELECT id
      FROM public.background_jobs
      WHERE status = 'pending'
        AND scheduled_for <= ${now}
      ORDER BY scheduled_for ASC
      FOR UPDATE SKIP LOCKED
      LIMIT ${safeLimit}
    )
    UPDATE public.background_jobs b
    SET status = 'running',
        attempts = COALESCE(b.attempts, 0) + 1,
        started_at = NOW(),
        updated_at = NOW()
    FROM next_jobs
    WHERE b.id = next_jobs.id
    RETURNING b.*
  `;

  return claimedRows.map((j) => ({
    id: j.id,
    job_type: j.job_type,
    payload: (j.payload as Record<string, any>) || {},
    status: j.status,
    attempts: j.attempts,
    max_attempts: j.max_attempts,
    error: j.error,
    scheduled_for: j.scheduled_for.toISOString(),
    started_at: j.started_at ? j.started_at.toISOString() : null,
    completed_at: j.completed_at ? j.completed_at.toISOString() : null,
    created_at: j.created_at.toISOString(),
    updated_at: j.updated_at.toISOString(),
  }));
}

/**
 * Execute a single background job by type.
 */
export async function executeJob(job: {
  id: string;
  job_type: string;
  payload: Record<string, any>;
  attempts: number;
  max_attempts: number;
}) {
  console.log(`[Queue Runner] Processing job ${job.id} (${job.job_type})...`);

  try {
    const registered = customJobHandlers.get(job.job_type as BackgroundJobType);
    if (registered) {
      await registered(job.payload as any);
    } else {
      switch (job.job_type) {
        case "SEND_BROADCAST_NOTICE": {
          const { title, content, targetDepartment, targetYear } = job.payload;

          const where: Prisma.StudentWhereInput = { deletedAt: null };
          if (targetDepartment) where.department = String(targetDepartment);
          if (targetYear) where.year = Number(targetYear);

          const targetStudents = await prisma.student.findMany({
            where,
            select: { id: true, userId: true },
            take: 5000,
          });

          if (targetStudents.length > 0) {
            const notifications = targetStudents
              .filter((s): s is { id: string; userId: string } => Boolean(s.userId))
              .map((s) => ({
                userId: s.userId,
                title: `Placement Notice: ${title}`,
                message: (content || "").substring(0, 150),
                type: "notice",
                isRead: false,
                link: "/dashboard",
              }));

            const CHUNK_SIZE = 100;
            for (let i = 0; i < notifications.length; i += CHUNK_SIZE) {
              const chunk = notifications.slice(i, i + CHUNK_SIZE);
              await prisma.notification.createMany({ data: chunk });
            }
          }
          break;
        }

        case "SEND_APPLICATION_NOTIFICATION": {
          const { applicationIds = [], stageName, status } = job.payload;
          if (applicationIds.length === 0) break;

          const apps = await prisma.application.findMany({
            where: { id: { in: applicationIds } },
            select: {
              id: true,
              studentId: true,
              student: { select: { userId: true, name: true } },
              drive: {
                select: {
                  roleTitle: true,
                  company: { select: { name: true } },
                },
              },
            },
          });

          if (apps.length > 0) {
            const notifications = apps
              .filter((a) => Boolean(a.student?.userId))
              .map((a) => {
                const companyName = a.drive?.company?.name || "Company";
                const roleTitle = a.drive?.roleTitle || "Placement Drive";
                return {
                  userId: a.student!.userId!,
                  title: `Application Update: ${companyName}`,
                  message: `Your application for ${roleTitle} is now in stage "${stageName || status}".`,
                  type: "application",
                  isRead: false,
                  link: "/applications",
                };
              });

            const CHUNK_SIZE = 100;
            for (let i = 0; i < notifications.length; i += CHUNK_SIZE) {
              const chunk = notifications.slice(i, i + CHUNK_SIZE);
              await prisma.notification.createMany({ data: chunk });
            }
          }
          break;
        }

        case "IMPORT_STUDENT_BATCH": {
          throw new Error(
            "No handler registered for IMPORT_STUDENT_BATCH. Ensure the students module registers its batch import handler."
          );
        }

        case "DRIVE_DEADLINE_SYNC": {
          const now = new Date();

          const expiredRes = await prisma.jobDrive.updateMany({
            where: {
              applicationEnd: { lt: now },
              status: "active",
            },
            data: {
              status: "closed",
              updatedAt: now,
            },
          });

          if (expiredRes.count > 0) {
            console.log(`[Sync Drives] Closed ${expiredRes.count} expired job drives.`);
          }

          const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
          await prisma.backgroundJob.deleteMany({
            where: {
              status: { in: ["completed", "failed"] },
              createdAt: { lt: sevenDaysAgo },
            },
          });
          break;
        }

        case "DISPATCH_WEBHOOK": {
          const { url, event, data } = job.payload;
          if (!url || typeof url !== "string") throw new Error("Webhook URL is missing or invalid.");

          let parsed: URL;
          try {
            parsed = new URL(url);
          } catch {
            throw new Error(`Invalid webhook URL format: ${url}`);
          }

          if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
            throw new Error(`Unsupported webhook protocol: ${parsed.protocol}`);
          }

          if (process.env.NODE_ENV === "production" && parsed.protocol !== "https:") {
            throw new Error("Outbound webhooks must use HTTPS in production.");
          }

          const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, "");
          const BLOCKED_HOSTS = [
            "localhost",
            "127.0.0.1",
            "0.0.0.0",
            "::1",
            "::",
            "169.254.169.254",
            "metadata.google.internal",
          ];

          const isRestricted =
            BLOCKED_HOSTS.includes(host) ||
            host.endsWith(".internal") ||
            host.endsWith(".local") ||
            host.endsWith(".localhost") ||
            /^10\./.test(host) ||
            /^192\.168\./.test(host) ||
            /^172\.(1[6-9]|2[0-9]|3[0-1])\./.test(host) ||
            /^127\./.test(host) ||
            /^0\./.test(host) ||
            /^169\.254\./.test(host) ||
            /^100\.(6[4-9]|[7-9]\d|1[0-1]\d|12[0-7])\./.test(host) ||
            /^(fc|fd)[0-9a-f]{2}:/i.test(host) ||
            /^fe[89ab][0-9a-f]:/i.test(host) ||
            /^::ffff:(127\.|10\.|192\.168\.|169\.254\.|0\.)/i.test(host);

          const isExplicitTestLoopback =
            (process.env.NODE_ENV === "test" || process.env.APP_ENV === "test") &&
            process.env.ALLOW_TEST_LOCALHOST_WEBHOOK === "true";

          if (isRestricted && !isExplicitTestLoopback) {
            throw new Error(`Outbound webhook destination '${host}' is restricted for security.`);
          }

          const res = await fetch(url, {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              "User-Agent": "Placely-Background-Queue/1.0",
            },
            body: JSON.stringify({
              event,
              data,
              timestamp: new Date().toISOString(),
            }),
            redirect: "error",
            signal: AbortSignal.timeout(10_000),
          });
          await res.body?.cancel().catch(() => {});

          if (!res.ok) {
            throw new Error(`Webhook responder returned HTTP ${res.status}: ${res.statusText}`);
          }
          break;
        }

        case "SEND_DEADLINE_REMINDER": {
          const { driveId, hoursLeft } = job.payload;
          if (!driveId) break;

          const drive = await prisma.jobDrive.findUnique({
            where: { id: driveId },
            select: {
              id: true,
              roleTitle: true,
              applicationEnd: true,
              company: { select: { name: true } },
            },
          });

          if (drive) {
            const companyName = drive.company?.name || "Company";
            const applied = await prisma.application.findMany({
              where: { driveId },
              select: { studentId: true },
            });
            const appliedStudentIds = new Set(applied.map((a) => a.studentId).filter(Boolean));

            const students = await prisma.student.findMany({
              take: 500,
              select: { id: true, userId: true },
            });

            const unapplied = students.filter((s) => s.userId && !appliedStudentIds.has(s.id));
            const notifications = unapplied.slice(0, 100).map((s) => ({
              userId: s.userId!,
              title: `Application Deadline Alert: ${companyName}`,
              message: `Deadline approaching for ${drive.roleTitle}${hoursLeft ? ` in ~${hoursLeft} hours` : ""}. Submit your application before it closes!`,
              type: "warning",
              isRead: false,
              link: `/drives`,
            }));

            if (notifications.length > 0) {
              await prisma.notification.createMany({ data: notifications });
            }
          }
          break;
        }

        case "EVALUATE_ELIGIBILITY_SHORTLIST": {
          const { driveId } = job.payload;
          if (!driveId) break;

          const drive = await prisma.jobDrive.findUnique({
            where: { id: driveId },
            select: { id: true, eligibilityRules: true },
          });

          if (drive && drive.eligibilityRules) {
            const rules = drive.eligibilityRules as Record<string, any>;
            const where: Prisma.StudentWhereInput = { deletedAt: null };
            const minCgpa = rules.min_cgpa ?? rules.minCgpa;
            const maxArrears = rules.max_active_arrears ?? rules.maxArrears;
            if (minCgpa !== undefined && minCgpa !== null) {
              where.cgpa = { gte: Number(minCgpa) };
            }
            if (maxArrears !== undefined && maxArrears !== null) {
              where.activeArrears = { lte: Number(maxArrears) };
            }
            const eligible = await prisma.student.findMany({
              where,
              select: { id: true, cgpa: true, activeArrears: true, department: true },
              take: 5000,
            });
            console.log(`[Queue Runner] Evaluated shortlist for drive ${driveId}: ${eligible.length} candidates`);
          }
          break;
        }

        default:
          console.warn(`[Queue Runner] Unknown job type: ${job.job_type}`);
      }
    }

    await prisma.backgroundJob.updateMany({
      where: { id: job.id },
      data: {
        status: "completed",
        completedAt: new Date(),
        updatedAt: new Date(),
      },
    });

    console.log(`[Queue Runner] Job ${job.id} completed successfully.`);
    return { success: true, jobId: job.id };
  } catch (err: unknown) {
    const errorMsg = err instanceof Error ? err.message : String(err);
    console.error(`[Queue Runner] Job ${job.id} failed:`, errorMsg);

    const isExhausted = job.attempts >= job.max_attempts;
    const backoffSeconds = Math.min(3600, 30 * Math.pow(2, Math.max(0, job.attempts - 1)));
    const nextScheduledFor = new Date(Date.now() + backoffSeconds * 1000);

    await prisma.backgroundJob.updateMany({
      where: { id: job.id },
      data: {
        status: isExhausted ? "failed" : "pending",
        error: errorMsg,
        updatedAt: new Date(),
        ...(isExhausted ? {} : { scheduledFor: nextScheduledFor }),
      },
    });

    return { success: false, jobId: job.id, error: errorMsg };
  }
}

let cycleInProgress = false;

/**
 * Run a full processing batch cycle (processes all currently claimable jobs).
 * Uses an in-process overlap guard in addition to PostgreSQL FOR UPDATE SKIP LOCKED.
 */
export async function runJobProcessingCycle(limit: number = 20) {
  if (cycleInProgress) {
    return {
      skipped: true,
      reason: "cycle_already_running",
      processedCount: 0,
      results: [],
    };
  }

  cycleInProgress = true;
  const startedAt = performance.now();
  try {
    const jobs = await claimPendingJobs(limit);
    const results = [];
    let succeeded = 0;
    let failed = 0;
    let lastError: string | null = null;

    for (const job of jobs) {
      const res = await executeJob(job as any);
      results.push(res);
      if (res.success) succeeded += 1;
      else {
        failed += 1;
        lastError = res.error ?? "Job failed";
      }
    }

    const durationMs = Number((performance.now() - startedAt).toFixed(2));
    recordJobCycleMetric({
      processed: jobs.length,
      succeeded,
      failed,
      lastError,
    });

    if (jobs.length > 0) {
      logStructured({
        severity: failed > 0 ? "warn" : "info",
        operation: "queue.cycle",
        durationMs,
        meta: { processedCount: jobs.length, succeeded, failed },
      });
    }

    return {
      processedCount: jobs.length,
      succeeded,
      failed,
      durationMs,
      results,
    };
  } catch (err: unknown) {
    recordJobCycleMetric({
      processed: 0,
      succeeded: 0,
      failed: 1,
      lastError: err instanceof Error ? err.message : String(err),
    });
    logStructured({
      severity: "error",
      operation: "queue.cycle",
      durationMs: Number((performance.now() - startedAt).toFixed(2)),
      error: sanitizeErrorForLog(err),
    });
    throw err;
  } finally {
    cycleInProgress = false;
  }
}
