import "server-only";
import { getOperationalMetricsSnapshot } from "@/shared/observability/metrics";
import { fetchTableMetricsCounts } from "../repositories/settings-repo";
import type { FreeTierQuotas } from "../types";

/**
 * Returns infrastructure health and usage metrics against the $0 Free Tier boundaries.
 */
export async function getInfrastructureMetrics() {
  const { dbLatencyMs, rowCounts, pendingJobsCount, failedJobsCount } = await fetchTableMetricsCounts();

  const totalRows = Object.values(rowCounts).reduce((acc, count) => acc + count, 0);
  const estimatedBytes = totalRows * 2048;
  const estimatedStorageMb = Number((estimatedBytes / (1024 * 1024)).toFixed(2));

  const quotas: FreeTierQuotas = {
    supabase: {
      maxStorageMb: 500,
      maxMonthlyActiveUsers: 50000,
      estimatedStorageMb,
      usagePercent: Number(((estimatedStorageMb / 500) * 100).toFixed(2)),
    },
    cloudflareR2: {
      maxStorageGb: 10,
      maxClassAOperationsPerMonth: 1000000,
      maxClassBOperationsPerMonth: 10000000,
      costUsd: 0.0,
    },
    cloudflareWorkers: {
      maxRequestsPerDay: 100000,
      maxCpuTimePerRequestMs: 10,
      costUsd: 0.0,
    },
  };

  return {
    status: "healthy",
    timestamp: new Date().toISOString(),
    database: {
      latencyMs: dbLatencyMs,
      totalRows,
      tableCounts: rowCounts,
    },
    queue: {
      pending: pendingJobsCount,
      failed: failedJobsCount,
    },
    runtime: getOperationalMetricsSnapshot(),
    quotas,
    costOptimizationRecommendations: [
      "Store all binary files (resumes, avatars) exclusively in Cloudflare R2 rather than DB bytea.",
      "Background job records are auto-pruned after 7 days to preserve Supabase 500MB free quota.",
      "Use direct Supabase connection pooling (port 6543) in serverless environments to minimize connection overhead.",
      "Evaluate Neon serverless PostgreSQL when autoscaling to zero or branching is needed.",
    ],
  };
}
