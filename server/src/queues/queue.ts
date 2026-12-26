/**
 * PURPOSE: Defines and exports the single BullMQ Queue instance the API
 * uses to enqueue jobs. This is the "producer" side of the
 * producer-consumer pattern; worker/src/worker.ts is the "consumer".
 *
 * WHY ONE QUEUE INSTEAD OF THREE (high/medium/low)
 * A common beginner mistake is creating separate BullMQ queues per
 * priority. That actually makes priority WORSE, not better: three
 * independent queues have no shared ordering, so a worker consuming
 * "round robin" across them can still process a low-priority job before
 * an older high-priority one. BullMQ instead supports a native numeric
 * `priority` option on a SINGLE queue -- lower number = dequeued first.
 * We map our HIGH/MEDIUM/LOW labels to numbers (see constants.ts) and
 * let BullMQ's internal sorted-set do the ordering correctly.
 *
 * WHY DELAYED JOBS use BullMQ's built-in `delay` option
 * BullMQ stores delayed jobs in a Redis sorted set keyed by "ready
 * timestamp" and moves them to the active wait list automatically when
 * that timestamp passes -- no polling/cron needed on our side.
 *
 * WHY RETRY + EXPONENTIAL BACKOFF are configured PER JOB (attempts +
 * backoff options), not hand-rolled with try/catch loops in the worker
 * BullMQ already implements the retry state machine correctly
 * (attemptsMade tracking, backoff delay scheduling, moving to `failed`
 * after the last attempt). Reimplementing that ourselves would be
 * reinventing a well-tested wheel and is a common interview red flag
 * ("why didn't you just use the queue's built-in retry?").
 *
 * DEAD LETTER QUEUE (DLQ)
 * BullMQ doesn't have a first-class "DLQ" concept, so we implement it
 * explicitly: when a job exhausts all attempts, the worker's `failed`
 * event handler (see worker/src/worker.ts) moves it to our own
 * `dead_letter` status in Mongo and logs it, rather than letting it
 * silently disappear into BullMQ's internal `failed` set. This is the
 * standard way to build a DLQ on top of a queue that doesn't natively
 * ship one (same idea as SQS's separate DLQ, implemented manually here).
 */
import { Queue } from 'bullmq';
import { getRedisOptions } from '../config/redis';
import { logger } from '../config/logger';
import { ApiError } from '../utils/ApiError';
import {
  QUEUE_NAMES,
  PRIORITY_WEIGHT,
  DEFAULT_MAX_ATTEMPTS,
  BACKOFF_BASE_DELAY_MS,
  BACKOFF_TYPE,
  BackoffType,
  JobPriority,
  normalizePriority,
} from '../constants';

let queueInstance: Queue | null = null;

export function getJobsQueue(): Queue {
  if (!queueInstance) {
    queueInstance = new Queue(QUEUE_NAMES.JOBS, {
      connection: getRedisOptions(),
      defaultJobOptions: {
        removeOnComplete: { age: 60 * 60 * 24, count: 1000 }, // keep Redis lean; Mongo is history of record
        removeOnFail: false, // keep failed jobs in BullMQ until DLQ handling reads them
      },
    });
    queueInstance.on('error', (err) => {
      logger.error({ err }, 'BullMQ queue error');
    });
  }
  return queueInstance;
}

async function ensureQueueReady(timeoutMs = 3000): Promise<Queue> {
  const queue = getJobsQueue();
  const client = await queue.client;
  if (client.status === 'ready') return queue;

  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => {
      cleanup();
      reject(new ApiError(503, 'Redis queue is unavailable. Start Redis or configure REDIS_URL.'));
    }, timeoutMs);
    const onReady = () => {
      cleanup();
      resolve();
    };
    const cleanup = () => {
      clearTimeout(timer);
      client.off('ready', onReady);
    };
    client.once('ready', onReady);
  });

  return queue;
}

export async function closeQueue(): Promise<void> {
  if (queueInstance) {
    await queueInstance.close();
    queueInstance = null;
  }
}

interface EnqueueParams {
  jobDocId: string; // Mongo Job _id, so the worker can look up/update the record
  type: string;
  payload: Record<string, unknown>;
  priority: JobPriority | 'medium';
  delayMs?: number;
  maxAttempts?: number;
  backoffType?: BackoffType;
  backoffDelayMs?: number;
}

export async function enqueueJob({
  jobDocId,
  type,
  payload,
  priority,
  delayMs,
  maxAttempts,
  backoffType,
  backoffDelayMs,
}: EnqueueParams) {
  const queue = await ensureQueueReady();
  const normalizedPriority = normalizePriority(priority);
  const bullJob = await queue.add(
    type,
    { jobDocId, payload },
    {
      priority: PRIORITY_WEIGHT[normalizedPriority],
      delay: delayMs,
      attempts: maxAttempts ?? DEFAULT_MAX_ATTEMPTS,
      backoff: {
        type: backoffType ?? BACKOFF_TYPE.EXPONENTIAL,
        delay: backoffDelayMs ?? BACKOFF_BASE_DELAY_MS,
      },
    }
  );
  return bullJob.id as string;
}

export async function removeQueuedJob(bullJobId: string) {
  const queue = await ensureQueueReady();
  const bullJob = await queue.getJob(bullJobId);
  if (!bullJob) return;
  try {
    await bullJob.remove();
  } catch (err) {
    // If a worker currently holds the lock on this job, BullMQ rejects remove();
    // the worker checks Mongo status === 'cancelled' before committing final state.
    if (err instanceof Error && /locked|active/i.test(err.message)) {
      return;
    }
    throw err;
  }
}

export async function retryQueuedJob({
  jobDocId,
  type,
  payload,
  priority,
  maxAttempts,
  backoffType,
  backoffDelayMs,
}: EnqueueParams) {
  // Retrying manually (from the dashboard) re-enqueues as a brand-new
  // BullMQ job rather than reusing the old bullJobId, because a job that
  // reached 'failed' with attempts exhausted cannot be resumed in place.
  return enqueueJob({ jobDocId, type, payload, priority, maxAttempts, backoffType, backoffDelayMs });
}

export async function getQueueHealth() {
  const queue = await ensureQueueReady();
  const client = (await queue.client) as unknown as { ping: () => Promise<string> };
  const start = Date.now();
  await client.ping();
  const latencyMs = Date.now() - start;

  const [paused, counts] = await Promise.all([
    queue.isPaused(),
    queue.getJobCounts('wait', 'prioritized', 'active', 'delayed', 'completed', 'failed', 'paused'),
  ]);

  return {
    name: queue.name,
    paused,
    redisStatus: 'connected' as const,
    latencyMs,
    counts,
  };
}

export async function pauseQueue() {
  const queue = await ensureQueueReady();
  await queue.pause();
}

export async function resumeQueue() {
  const queue = await ensureQueueReady();
  await queue.resume();
}

export async function cleanQueue(status: 'completed' | 'failed', graceMs = 0, limit = 1000) {
  const queue = await ensureQueueReady();
  return queue.clean(graceMs, limit, status);
}
