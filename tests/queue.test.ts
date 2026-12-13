import test from 'node:test';
import assert from 'node:assert/strict';
import { enqueueJob, claimPendingJobs, executeJob } from '../src/infrastructure/queue';
import { serverDb } from '../src/infrastructure/database/server-db';

test('Queue Service: Enqueue and claim a pending job', async () => {
  const testPayload = {
    url: 'http://127.0.0.1:9999/webhook-test',
    event: 'test_event',
    data: { hello: 'world' },
  };

  const job = await enqueueJob('DISPATCH_WEBHOOK', testPayload, { maxAttempts: 2 });
  assert.ok(job);
  assert.equal(job.job_type, 'DISPATCH_WEBHOOK');
  assert.equal(job.status, 'pending');
  assert.equal(job.max_attempts, 2);

  // Claim job
  const claimed = await claimPendingJobs(20);
  const matched = claimed.find((j: any) => j.id === job.id);
  assert.ok(matched, 'Job should be successfully claimed');
  assert.equal(matched.status, 'running');
  assert.equal(matched.attempts, 1);

  // Clean up
  await serverDb.from('background_jobs').delete().eq('id', job.id);
});

test('Queue Service: Retry and exponential backoff on failure', async () => {
  const badWebhookPayload = {
    url: 'http://invalid-nonexistent-domain-xyz.local/webhook',
    event: 'failure_test',
    data: {},
  };

  const job = await enqueueJob('DISPATCH_WEBHOOK', badWebhookPayload, { maxAttempts: 3 });
  assert.ok(job);

  // Execute failure attempt 1
  const result1 = await executeJob({
    id: job.id,
    job_type: 'DISPATCH_WEBHOOK',
    payload: badWebhookPayload,
    attempts: 1,
    max_attempts: 3,
  });

  assert.equal(result1.success, false);

  const { data: jobAfterAttempt1 } = await serverDb
    .from('background_jobs')
    .select('status, scheduled_for, error')
    .eq('id', job.id)
    .single();

  assert.equal(jobAfterAttempt1?.status, 'pending');
  assert.ok(jobAfterAttempt1?.scheduled_for);
  const scheduledTime = new Date(
    jobAfterAttempt1.scheduled_for.endsWith('Z')
      ? jobAfterAttempt1.scheduled_for
      : jobAfterAttempt1.scheduled_for + 'Z'
  ).getTime();
  assert.ok(scheduledTime > Date.now());

  // Execute exhaustion attempt 3
  const resultExhausted = await executeJob({
    id: job.id,
    job_type: 'DISPATCH_WEBHOOK',
    payload: badWebhookPayload,
    attempts: 3,
    max_attempts: 3,
  });

  assert.equal(resultExhausted.success, false);

  const { data: jobExhausted } = await serverDb
    .from('background_jobs')
    .select('status, error')
    .eq('id', job.id)
    .single();

  assert.equal(jobExhausted?.status, 'failed');
  assert.ok(jobExhausted?.error);

  // Cleanup
  await serverDb.from('background_jobs').delete().eq('id', job.id);
});

test('Queue Service: Concurrent workers never claim the same job (FOR UPDATE SKIP LOCKED)', async () => {
  const createdIds: string[] = [];
  try {
    for (let i = 0; i < 6; i++) {
      const job = await enqueueJob('DISPATCH_WEBHOOK', {
        url: 'http://127.0.0.1:9999/concurrent-test',
        event: `concurrent_${i}`,
        data: { i },
      });
      createdIds.push(job.id);
    }

    const [batchA, batchB, batchC] = await Promise.all([
      claimPendingJobs(10),
      claimPendingJobs(10),
      claimPendingJobs(10),
    ]);

    const claimedForTest = [...batchA, ...batchB, ...batchC].filter((j) =>
      createdIds.includes(j.id)
    );
    const uniqueClaimedIds = new Set(claimedForTest.map((j) => j.id));

    assert.equal(claimedForTest.length, 6, 'Each job should be claimed exactly once across concurrent workers');
    assert.equal(uniqueClaimedIds.size, 6, 'No duplicate job IDs may be claimed by concurrent workers');
    for (const j of claimedForTest) {
      assert.equal(j.attempts, 1);
      assert.equal(j.status, 'running');
    }
  } finally {
    if (createdIds.length > 0) {
      await serverDb.from('background_jobs').delete().in('id', createdIds);
    }
  }
});

test('Queue Service: Stale 10-minute running lease is recovered for cron retry or marked failed', async () => {
  const staleRetryJob = await enqueueJob('DISPATCH_WEBHOOK', {
    url: 'http://127.0.0.1:9999/stale-retry',
    event: 'stale_retry',
    data: {},
  }, { maxAttempts: 3 });

  const staleExhaustedJob = await enqueueJob('DISPATCH_WEBHOOK', {
    url: 'http://127.0.0.1:9999/stale-exhausted',
    event: 'stale_exhausted',
    data: {},
  }, { maxAttempts: 2 });

  try {
    const expiredStartedAt = new Date(Date.now() - 11 * 60 * 1000).toISOString();
    await serverDb
      .from('background_jobs')
      .update({ status: 'running', attempts: 1, started_at: expiredStartedAt })
      .eq('id', staleRetryJob.id);

    await serverDb
      .from('background_jobs')
      .update({ status: 'running', attempts: 2, started_at: expiredStartedAt })
      .eq('id', staleExhaustedJob.id);

    const claimed = await claimPendingJobs(20);
    const reclaimedRetry = claimed.find((j) => j.id === staleRetryJob.id);
    assert.ok(reclaimedRetry, 'Expired running job below maxAttempts should be recovered and re-claimed');
    assert.equal(reclaimedRetry.attempts, 2);

    const { data: exhaustedRow } = await serverDb
      .from('background_jobs')
      .select('status, error')
      .eq('id', staleExhaustedJob.id)
      .single();
    assert.equal(exhaustedRow?.status, 'failed');
    assert.match(exhaustedRow?.error || '', /lease expiration/i);
  } finally {
    await serverDb.from('background_jobs').delete().in('id', [staleRetryJob.id, staleExhaustedJob.id]);
  }
});

test('Queue Service: triggerAsyncWorkerWakeup handles outside-request fallback, network errors, timeouts, and HTTP 500 safely', async () => {
  const prevWorkerUrl = process.env.CLOUDFLARE_WORKER_URL;
  const prevSecret = process.env.QUEUE_SECRET_KEY;
  const originalFetch = globalThis.fetch;
  const createdIds: string[] = [];

  process.env.CLOUDFLARE_WORKER_URL = 'https://worker.example.test/wake';
  process.env.QUEUE_SECRET_KEY = 'test-queue-secret';

  try {
    // 1. Network failure
    let fetchCalls = 0;
    let capturedTimeoutSignal: AbortSignal | undefined;
    globalThis.fetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
      fetchCalls += 1;
      capturedTimeoutSignal = init?.signal ?? undefined;
      throw new Error('ECONNREFUSED');
    }) as typeof fetch;

    const job1 = await enqueueJob('DISPATCH_WEBHOOK', {
      url: 'http://127.0.0.1:9999/wakeup-net-err',
      event: 'net_err',
      data: {},
    });
    createdIds.push(job1.id);
    assert.equal(fetchCalls, 1);
    assert.ok(capturedTimeoutSignal instanceof AbortSignal, 'Wakeup fetch must pass AbortSignal.timeout(4000)');

    // 2. Timeout / AbortError
    globalThis.fetch = (async () => {
      const err = new Error('The operation was aborted due to timeout');
      err.name = 'TimeoutError';
      throw err;
    }) as typeof fetch;

    const job2 = await enqueueJob('DISPATCH_WEBHOOK', {
      url: 'http://127.0.0.1:9999/wakeup-timeout',
      event: 'timeout',
      data: {},
    });
    createdIds.push(job2.id);

    // 3. Worker HTTP 500 error
    globalThis.fetch = (async () => new Response('Upstream error', { status: 500 })) as typeof fetch;
    const job3 = await enqueueJob('DISPATCH_WEBHOOK', {
      url: 'http://127.0.0.1:9999/wakeup-http-500',
      event: 'http_500',
      data: {},
    });
    createdIds.push(job3.id);

    await new Promise((r) => setTimeout(r, 20));
  } finally {
    globalThis.fetch = originalFetch;
    if (prevWorkerUrl === undefined) delete process.env.CLOUDFLARE_WORKER_URL;
    else process.env.CLOUDFLARE_WORKER_URL = prevWorkerUrl;
    if (prevSecret === undefined) delete process.env.QUEUE_SECRET_KEY;
    else process.env.QUEUE_SECRET_KEY = prevSecret;
    if (createdIds.length > 0) {
      await serverDb.from('background_jobs').delete().in('id', createdIds);
    }
  }
});
