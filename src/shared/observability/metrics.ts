const LATENCY_SAMPLE_LIMIT = 256;
const MAX_TRACKED_ENDPOINTS = 100;

interface MetricsState {
  startedAt: number;
  totalRequests: number;
  error4xxCount: number;
  error5xxCount: number;
  latenciesMs: number[];
  latencyCursor: number;
  endpointErrors: Map<string, number>;
  jobs: {
    cyclesRun: number;
    processed: number;
    succeeded: number;
    failed: number;
    lastSuccessAt: string | null;
    lastFailureAt: string | null;
    lastError: string | null;
  };
}

const globalForMetrics = globalThis as unknown as {
  __placelyMetrics?: MetricsState;
};

function getMetricsState(): MetricsState {
  if (!globalForMetrics.__placelyMetrics) {
    globalForMetrics.__placelyMetrics = {
      startedAt: Date.now(),
      totalRequests: 0,
      error4xxCount: 0,
      error5xxCount: 0,
      latenciesMs: [],
      latencyCursor: 0,
      endpointErrors: new Map<string, number>(),
      jobs: {
        cyclesRun: 0,
        processed: 0,
        succeeded: 0,
        failed: 0,
        lastSuccessAt: null,
        lastFailureAt: null,
        lastError: null,
      },
    };
  }
  return globalForMetrics.__placelyMetrics;
}

export function recordRequestMetric(params: {
  endpoint: string;
  durationMs: number;
  statusCode: number;
}): void {
  try {
    const state = getMetricsState();
    state.totalRequests += 1;
    if (params.statusCode >= 500) state.error5xxCount += 1;
    else if (params.statusCode >= 400) state.error4xxCount += 1;

    const cleanMs = Math.max(0, Number(params.durationMs.toFixed(2)));
    if (state.latenciesMs.length < LATENCY_SAMPLE_LIMIT) {
      state.latenciesMs.push(cleanMs);
    } else {
      state.latenciesMs[state.latencyCursor] = cleanMs;
      state.latencyCursor = (state.latencyCursor + 1) % LATENCY_SAMPLE_LIMIT;
    }

    if (params.statusCode >= 500) {
      if (state.endpointErrors.size >= MAX_TRACKED_ENDPOINTS && !state.endpointErrors.has(params.endpoint)) {
        const oldest = state.endpointErrors.keys().next().value;
        if (oldest) state.endpointErrors.delete(oldest);
      }
      state.endpointErrors.set(
        params.endpoint,
        (state.endpointErrors.get(params.endpoint) ?? 0) + 1
      );
    }
  } catch {
    // Monitoring must never break application execution
  }
}

export function recordJobCycleMetric(params: {
  processed: number;
  succeeded: number;
  failed: number;
  lastError?: string | null;
}): void {
  try {
    const state = getMetricsState();
    state.jobs.cyclesRun += 1;
    state.jobs.processed += params.processed;
    state.jobs.succeeded += params.succeeded;
    state.jobs.failed += params.failed;
    const now = new Date().toISOString();
    if (params.succeeded > 0) state.jobs.lastSuccessAt = now;
    if (params.failed > 0) {
      state.jobs.lastFailureAt = now;
      state.jobs.lastError = params.lastError ?? "Job execution failed";
    }
  } catch {
    // Monitoring must never break background processing
  }
}

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[idx];
}

export function getOperationalMetricsSnapshot() {
  const state = getMetricsState();
  const sortedLatencies = [...state.latenciesMs].sort((a, b) => a - b);
  const mem = process.memoryUsage();
  const cpu = process.cpuUsage();

  return {
    uptimeSeconds: Math.floor(process.uptime()),
    requests: {
      total: state.totalRequests,
      error4xx: state.error4xxCount,
      error5xx: state.error5xxCount,
      latencyMs: {
        p50: percentile(sortedLatencies, 50),
        p95: percentile(sortedLatencies, 95),
        p99: percentile(sortedLatencies, 99),
        samples: sortedLatencies.length,
      },
      recentServerErrorsByEndpoint: Object.fromEntries(state.endpointErrors.entries()),
    },
    process: {
      rssMb: Number((mem.rss / (1024 * 1024)).toFixed(2)),
      heapUsedMb: Number((mem.heapUsed / (1024 * 1024)).toFixed(2)),
      heapTotalMb: Number((mem.heapTotal / (1024 * 1024)).toFixed(2)),
      cpuUserMs: Math.round(cpu.user / 1000),
      cpuSystemMs: Math.round(cpu.system / 1000),
    },
    jobs: { ...state.jobs },
  };
}
