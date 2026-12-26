/**
 * PURPOSE: The actual "do the work" function BullMQ calls for every job.
 * In a real system this is where you'd send an email, resize an image,
 * call a third-party API, etc. Here it's a deliberately simple simulated
 * processor so the FOCUS stays on queue mechanics (priority, retry,
 * backoff, DLQ) -- the part that's actually being demonstrated.
 *
 * WHY throw TO SIGNAL FAILURE (not return an error object)
 * BullMQ's retry/backoff machinery is driven by the processor function
 * throwing -- that's the contract the library expects. Returning an
 * error object instead would silently look like "success" to BullMQ and
 * retries would never kick in. This is a common bug in real BullMQ code.
 *
 * SIMULATED FAILURE: ~20% of jobs of type "flaky-task" fail on purpose,
 * so you can actually WATCH the retry/backoff/DLQ pipeline work when
 * demoing this project in an interview.
 */
export async function processJob(type: string, payload: Record<string, unknown>): Promise<unknown> {
  const workMs = 400 + Math.random() * 1100;
  await new Promise((resolve) => setTimeout(resolve, workMs));

  if (payload.forceFail === true) {
    throw new Error(`Forced failure for ${type} (DLQ demo)`);
  }

  if (type === 'flaky-task' && Math.random() < 0.25) {
    throw new Error('Simulated transient failure (flaky-task)');
  }

  const processedAt = new Date().toISOString();

  if (type === 'send-email') {
    return {
      delivered: true,
      recipient: payload.to ?? 'user@example.com',
      subject: payload.subject ?? 'QueueFlow notification',
      messageId: `msg_${Math.random().toString(36).slice(2, 10)}`,
      processedAt,
    };
  }

  if (type === 'generate-report') {
    return {
      reportId: `rep_${Math.random().toString(36).slice(2, 10)}`,
      format: payload.format ?? 'pdf',
      rowsProcessed: payload.rows ?? 1250,
      sizeKb: Math.round(120 + Math.random() * 480),
      processedAt,
    };
  }

  if (type === 'webhook-dispatch') {
    return {
      dispatched: true,
      url: payload.url ?? 'https://example.com/webhooks/queueflow',
      httpStatus: 200,
      latencyMs: Math.round(workMs),
      processedAt,
    };
  }

  return { processedAt, echoedPayload: payload };
}
