/**
 * PURPOSE: The worker PROCESS entrypoint. Independent from the API --
 * run `npm start` in worker/ on as many machines/containers as you want
 * for horizontal scaling. Each instance:
 *  1. Registers itself in Mongo and sends a heartbeat every 5s.
 *  2. Pulls jobs off the shared BullMQ queue (Redis) with a concurrency
 *     limit, respecting priority/delay ordering set by the API.
 *  3. Updates Job + JobLog documents in Mongo as it processes.
 *  4. Publishes realtime events over Redis Pub/Sub for the API to relay.
 *  5. On final failure (all attempts exhausted), moves the job to our
 *     `dead_letter` status -- our hand-built Dead Letter Queue.
 *
 * WHY `concurrency` OPTION MATTERS (interview favorite)
 * BullMQ's Worker with `concurrency: N` processes up to N jobs
 * CONCURRENTLY on a single Node event loop by interleaving async
 * work (not real OS threads) -- ideal for I/O-bound job types (API
 * calls, DB writes). For CPU-bound work you'd want multiple worker
 * PROCESSES (horizontal scaling), not just raising concurrency, since
 * Node is single-threaded for CPU-bound code. Explaining this
 * distinction is a strong system-design signal.
 */
import { Worker, Job as BullJob, UnrecoverableError } from 'bullmq';
import { getRedisOptions } from './config/redis';
import { connectDB, disconnectDB } from './config/db';
import { env } from './config/env';
import { logger } from './config/logger';
import {
  QUEUE_NAMES,
  JOB_STATUS,
  JOB_LOG_EVENT,
  JOB_LOG_LEVEL,
  WORKER_STATUS,
  BACKOFF_BASE_DELAY_MS,
} from './constants';
import { Job } from './models/Job';
import { JobLog } from './models/JobLog';
import { Worker as WorkerModel } from './models/Worker';
import { processJob } from './processors/job.processor';
import { publishEvent, closePublisher } from './events/publisher';
import os from 'os';
import crypto from 'crypto';

const WORKER_ID = `${os.hostname()}-${process.pid}-${crypto.randomBytes(3).toString('hex')}`;
const activeJobs = new Set<string>();

async function log(
  jobId: string,
  event: string,
  message?: string,
  opts?: { level?: string; attempt?: number; durationMs?: number; meta?: Record<string, unknown> }
) {
  await JobLog.create({
    job: jobId,
    event,
    level: opts?.level ?? JOB_LOG_LEVEL.INFO,
    message,
    attempt: opts?.attempt,
    workerId: WORKER_ID,
    durationMs: opts?.durationMs,
    meta: opts?.meta,
  });
}

async function sendHeartbeat(status: string, currentJobId: string | null) {
  const worker = await WorkerModel.findOneAndUpdate(
    { workerId: WORKER_ID },
    {
      $set: {
        status,
        currentJobId,
        concurrency: env.WORKER_CONCURRENCY,
        activeJobs: activeJobs.size,
        host: os.hostname(),
        pid: process.pid,
        lastHeartbeatAt: new Date(),
      },
    },
    { upsert: true, new: true, setDefaultsOnInsert: true }
  );
  await publishEvent('worker:updated', worker);
}

async function reportHeartbeat() {
  const status = activeJobs.size > 0 ? WORKER_STATUS.BUSY : WORKER_STATUS.ONLINE;
  const currentJobId = activeJobs.values().next().value ?? null;
  await sendHeartbeat(status, currentJobId);
}

async function main() {
  await connectDB();
  logger.info(`Worker ${WORKER_ID} connected to MongoDB`);

  await reportHeartbeat();
  const heartbeatInterval = setInterval(() => {
    reportHeartbeat().catch((err) => logger.error({ err }, 'Heartbeat failed'));
  }, 5000);

  const worker = new Worker(
    QUEUE_NAMES.JOBS,
    async (bullJob: BullJob) => {
      const { jobDocId, payload } = bullJob.data as { jobDocId: string; payload: Record<string, unknown> };

      const jobDoc = await Job.findById(jobDocId);
      if (!jobDoc) {
        throw new UnrecoverableError(`Job document ${jobDocId} not found in Mongo`);
      }
      if (jobDoc.status === JOB_STATUS.COMPLETED || jobDoc.status === JOB_STATUS.CANCELLED) {
        logger.info({ jobDocId, status: jobDoc.status }, 'Skipping already-finished/cancelled job');
        return { skipped: true, reason: jobDoc.status };
      }

      activeJobs.add(jobDocId);
      await reportHeartbeat();

      try {
        const attempt = bullJob.attemptsMade + 1;
        jobDoc.status = JOB_STATUS.RUNNING;
        jobDoc.startedAt = new Date();
        jobDoc.workerId = WORKER_ID;
        jobDoc.attemptsMade = attempt;
        jobDoc.nextRunAt = undefined;
        await jobDoc.save();
        await log(
          jobDocId,
          JOB_LOG_EVENT.STARTED,
          `Attempt ${attempt}/${jobDoc.maxAttempts} started on ${WORKER_ID}`,
          { level: JOB_LOG_LEVEL.INFO, attempt }
        );
        await publishEvent('job:updated', jobDoc);

        return await processJob(jobDoc.type, payload);
      } finally {
        activeJobs.delete(jobDocId);
      }
    },
    {
      connection: getRedisOptions(),
      concurrency: env.WORKER_CONCURRENCY,
    }
  );

  worker.on('error', (err) => {
    logger.error({ err }, 'BullMQ worker error');
  });

  // WHY listen on 'completed'/'failed' HERE instead of inside the
  // processor function above: the processor's job is ONLY to do the
  // work and return/throw. Persisting final state is a separate
  // concern (single responsibility) and BullMQ's events give us the
  // authoritative attemptsMade/finished state either way.
  worker.on('completed', async (bullJob, result) => {
    try {
      const { jobDocId } = bullJob.data as { jobDocId: string };
      const jobDoc = await Job.findById(jobDocId);
      if (!jobDoc) {
        await reportHeartbeat();
        return;
      }

      if (jobDoc.status === JOB_STATUS.CANCELLED || jobDoc.status === JOB_STATUS.COMPLETED) {
        await reportHeartbeat();
        return;
      }

      const durationMs = jobDoc.startedAt ? Date.now() - jobDoc.startedAt.getTime() : undefined;
      jobDoc.status = JOB_STATUS.COMPLETED;
      jobDoc.completedAt = new Date();
      jobDoc.nextRunAt = undefined;
      jobDoc.result = result;
      jobDoc.processingTimeMs = durationMs;
      await jobDoc.save();
      await log(jobDocId, JOB_LOG_EVENT.COMPLETED, 'Job completed successfully', {
        level: JOB_LOG_LEVEL.INFO,
        attempt: jobDoc.attemptsMade,
        durationMs,
      });
      await publishEvent('job:updated', jobDoc);
      await publishEvent('job:completed', jobDoc);
      await publishEvent('stats:updated', { jobId: jobDocId, status: jobDoc.status });
      await WorkerModel.updateOne({ workerId: WORKER_ID }, { $inc: { jobsProcessed: 1 } });
      await reportHeartbeat();
    } catch (err) {
      logger.error({ err, jobId: bullJob.id }, 'Failed to handle completed job event');
    }
  });

  worker.on('failed', async (bullJob, err) => {
    if (!bullJob) return;
    try {
      const { jobDocId } = bullJob.data as { jobDocId: string };
      const jobDoc = await Job.findById(jobDocId);
      if (!jobDoc) {
        await reportHeartbeat();
        return;
      }

      if (jobDoc.status === JOB_STATUS.CANCELLED) {
        await reportHeartbeat();
        return;
      }

      const maxAttempts = bullJob.opts.attempts ?? jobDoc.maxAttempts ?? 5;
      const exhausted = bullJob.attemptsMade >= maxAttempts;
      const failedAt = new Date();
      const baseDelay = jobDoc.backoffDelayMs ?? BACKOFF_BASE_DELAY_MS;
      const retryDelayMs =
        jobDoc.backoffType === 'fixed'
          ? baseDelay
          : baseDelay * Math.pow(2, Math.max(0, bullJob.attemptsMade - 1));

      if (exhausted) {
        // DEAD LETTER QUEUE: all attempts used up. We do NOT let this job
        // silently vanish -- it's explicitly marked so it shows up in a
        // "Dead Letter" filter on the dashboard for manual inspection or
        // manual retry (see jobService.retryJob).
        jobDoc.status = JOB_STATUS.DEAD_LETTER;
        jobDoc.nextRunAt = undefined;
        await log(
          jobDocId,
          JOB_LOG_EVENT.FAILED,
          `Moved to dead-letter after ${bullJob.attemptsMade} attempts: ${err.message}`,
          { level: JOB_LOG_LEVEL.ERROR, attempt: bullJob.attemptsMade }
        );
      } else {
        jobDoc.status = JOB_STATUS.FAILED;
        jobDoc.nextRunAt = new Date(failedAt.getTime() + retryDelayMs);
        await log(
          jobDocId,
          JOB_LOG_EVENT.RETRY,
          `Attempt ${bullJob.attemptsMade} failed, retrying in ${retryDelayMs}ms: ${err.message}`,
          { level: JOB_LOG_LEVEL.WARN, attempt: bullJob.attemptsMade }
        );
      }

      jobDoc.failReason = err.message;
      jobDoc.lastFailedAt = failedAt;
      jobDoc.attemptsMade = bullJob.attemptsMade;
      await jobDoc.save();
      await publishEvent('job:updated', jobDoc);
      await publishEvent('job:failed', jobDoc);
      await publishEvent('stats:updated', { jobId: jobDocId, status: jobDoc.status });
      await WorkerModel.updateOne({ workerId: WORKER_ID }, { $inc: { jobsFailed: 1 } });
      await reportHeartbeat();
    } catch (handlerErr) {
      logger.error({ err: handlerErr, jobId: bullJob.id }, 'Failed to handle failed job event');
    }
  });

  let shuttingDown = false;
  const shutdown = async (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info(`${signal} received, shutting down worker ${WORKER_ID}`);
    clearInterval(heartbeatInterval);
    await worker.close();
    const offlineWorker = await WorkerModel.findOneAndUpdate(
      { workerId: WORKER_ID },
      { $set: { status: WORKER_STATUS.OFFLINE, activeJobs: 0, currentJobId: null } },
      { new: true }
    );
    if (offlineWorker) {
      await publishEvent('worker:updated', offlineWorker).catch(() => undefined);
    }
    await closePublisher();
    await disconnectDB();
    process.exit(0);
  };
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));

  logger.info(`Worker ${WORKER_ID} listening for jobs (concurrency=${env.WORKER_CONCURRENCY})`);
}

main().catch((err) => {
  logger.error({ err }, 'Fatal error starting worker');
  process.exit(1);
});
