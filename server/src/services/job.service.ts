/**
 * PURPOSE: Orchestrates job creation, retry, cancel, update, and delete --
 * the layer that keeps Mongo (system of record) and BullMQ (scheduler)
 * consistent, and emits realtime events on every state change.
 *
 * WHY CREATE THE MONGO DOC *BEFORE* ENQUEUEING IN REDIS
 * We need a Mongo _id to pass into the BullMQ job payload (so the
 * worker knows which document to update). Creating Mongo first, then
 * enqueueing, means: if enqueue fails, we have an orphaned Mongo doc
 * with status=pending (recoverable / re-enqueue-able) rather than a
 * queued Redis job with no Mongo record to update (silently lost).
 * This is a deliberate "prefer a recoverable failure mode" choice --
 * a good interview trade-off to discuss (true exactly-once dual-write
 * is a hard distributed systems problem; this is the pragmatic version).
 */
import { jobRepository } from '../repositories/job.repository';
import { jobLogRepository, JobLogFilter } from '../repositories/jobLog.repository';
import { enqueueJob, removeQueuedJob, retryQueuedJob } from '../queues/queue';
import { ApiError } from '../utils/ApiError';
import { CreateJobInput, JobFilterQuery, UpdateJobInput } from '../interfaces';
import {
  BACKOFF_BASE_DELAY_MS,
  BACKOFF_TYPE,
  JOB_STATUS,
  JOB_LOG_EVENT,
  JOB_LOG_LEVEL,
  normalizePriority,
} from '../constants';
import { emitJobCreated, emitJobUpdated } from '../events/socket';

export const jobService = {
  async createJob(userId: string, input: CreateJobInput) {
    if (input.idempotencyKey) {
      const existing = await jobRepository.findByIdempotencyKey(userId, input.idempotencyKey);
      if (existing) {
        return { job: existing, deduplicated: true };
      }
    }

    const now = Date.now();
    let delayMs = input.delayMs ?? 0;
    let runAtDate: Date | undefined;
    if (input.runAt) {
      const parsedRunAt = new Date(input.runAt);
      if (Number.isNaN(parsedRunAt.getTime())) {
        throw new ApiError(400, 'Invalid runAt timestamp');
      }
      runAtDate = parsedRunAt;
      delayMs = Math.max(0, parsedRunAt.getTime() - now);
    } else if (delayMs > 0) {
      runAtDate = new Date(now + delayMs);
    }

    const normalizedPriority = normalizePriority(input.priority);
    const backoffType = input.backoffType ?? BACKOFF_TYPE.EXPONENTIAL;
    const backoffDelayMs = input.backoffDelayMs ?? BACKOFF_BASE_DELAY_MS;

    let job;
    try {
      job = await jobRepository.create({
        user: userId as any,
        name: input.name?.trim() || input.type,
        type: input.type,
        payload: input.payload,
        priority: normalizedPriority,
        maxAttempts: input.maxAttempts ?? 5,
        backoffType,
        backoffDelayMs,
        idempotencyKey: input.idempotencyKey || undefined,
        status: JOB_STATUS.PENDING,
        runAt: runAtDate,
        nextRunAt: runAtDate,
      });
    } catch (err) {
      if (
        input.idempotencyKey &&
        typeof err === 'object' &&
        err !== null &&
        'code' in err &&
        (err as { code?: unknown }).code === 11000
      ) {
        const existing = await jobRepository.findByIdempotencyKey(userId, input.idempotencyKey);
        if (existing) return { job: existing, deduplicated: true };
      }
      throw err;
    }

    await jobLogRepository.create(job.id, JOB_LOG_EVENT.CREATED, 'Job created', {
      level: JOB_LOG_LEVEL.INFO,
      meta: { priority: normalizedPriority, backoffType, backoffDelayMs },
    });

    const isScheduled = delayMs > 0;
    const bullJobId = await enqueueJob({
      jobDocId: job.id,
      type: input.type,
      payload: input.payload,
      priority: normalizedPriority,
      delayMs: isScheduled ? delayMs : undefined,
      maxAttempts: input.maxAttempts,
      backoffType,
      backoffDelayMs,
    });

    const targetStatus = isScheduled ? JOB_STATUS.SCHEDULED : JOB_STATUS.QUEUED;
    const updatedJob = (await jobRepository.markQueued(job.id, bullJobId, targetStatus)) ?? job;
    await jobLogRepository.create(
      job.id,
      isScheduled ? JOB_LOG_EVENT.SCHEDULED : JOB_LOG_EVENT.QUEUED,
      isScheduled
        ? `Job scheduled for ${runAtDate?.toISOString()}`
        : 'Job enqueued to BullMQ'
    );

    emitJobCreated(updatedJob);
    return { job: updatedJob, deduplicated: false };
  },

  async listJobs(filters: JobFilterQuery) {
    return jobRepository.findWithFilters(filters);
  },

  async listScheduledJobs(userId: string | undefined, page?: number, limit?: number) {
    return jobRepository.findScheduled(userId, page, limit);
  },

  async listDlqJobs(userId: string | undefined, search?: string, page?: number, limit?: number) {
    return jobRepository.findDeadLetter(userId, search, page, limit);
  },

  async retryAllDlq(userId: string) {
    const dlqJobs = await jobRepository.findAllDeadLetterForUser(userId);
    let requeuedCount = 0;
    for (const job of dlqJobs) {
      try {
        await jobService.retryJob(job.id, job.user.toString());
        requeuedCount += 1;
      } catch {
        // Skip jobs already claimed concurrently
      }
    }
    return { requeuedCount };
  },

  async getJobWithLogs(jobId: string, userId: string, isAdmin: boolean, logFilter?: JobLogFilter) {
    const job = isAdmin
      ? await jobRepository.findById(jobId)
      : await jobRepository.findByIdForUser(jobId, userId);
    if (!job) throw new ApiError(404, 'Job not found');
    const logs = await jobLogRepository.findByJob(jobId, logFilter);
    return { job, logs };
  },

  async updateJob(jobId: string, userId: string, update: UpdateJobInput) {
    const job = await jobRepository.findByIdForUser(jobId, userId);
    if (!job) throw new ApiError(404, 'Job not found');
    if (![JOB_STATUS.PENDING, JOB_STATUS.SCHEDULED].includes(job.status as any)) {
      throw new ApiError(400, `Cannot edit a job in '${job.status}' status`);
    }

    const nextPriority = update.priority ? normalizePriority(update.priority) : normalizePriority(job.priority);
    const nextPayload = update.payload ?? job.payload;
    let nextDelayMs: number | undefined;
    let nextRunAt = job.runAt;

    if (update.runAt !== undefined) {
      const parsed = new Date(update.runAt);
      if (Number.isNaN(parsed.getTime())) throw new ApiError(400, 'Invalid runAt timestamp');
      nextRunAt = parsed;
      nextDelayMs = Math.max(0, parsed.getTime() - Date.now());
    } else if (update.delayMs !== undefined) {
      nextDelayMs = update.delayMs;
      nextRunAt = update.delayMs > 0 ? new Date(Date.now() + update.delayMs) : undefined;
    } else if (job.runAt) {
      nextDelayMs = Math.max(0, job.runAt.getTime() - Date.now());
    }

    if (update.name !== undefined) job.name = update.name;
    job.payload = nextPayload;
    job.priority = nextPriority;
    job.runAt = nextRunAt;
    job.nextRunAt = nextRunAt;

    if (job.status === JOB_STATUS.SCHEDULED) {
      if (job.bullJobId) {
        await removeQueuedJob(job.bullJobId);
      }
      const newBullId = await enqueueJob({
        jobDocId: job.id,
        type: job.type,
        payload: nextPayload,
        priority: nextPriority,
        delayMs: nextDelayMs && nextDelayMs > 0 ? nextDelayMs : undefined,
        maxAttempts: job.maxAttempts,
        backoffType: job.backoffType,
        backoffDelayMs: job.backoffDelayMs,
      });
      job.bullJobId = newBullId;
      job.status = nextDelayMs && nextDelayMs > 0 ? JOB_STATUS.SCHEDULED : JOB_STATUS.QUEUED;
      await jobLogRepository.create(
        job.id,
        JOB_LOG_EVENT.RESCHEDULED,
        nextRunAt ? `Rescheduled for ${nextRunAt.toISOString()}` : 'Moved to immediate execution'
      );
    }

    await job.save();
    emitJobUpdated(job);
    return job;
  },

  async cancelJob(jobId: string, userId: string) {
    const job = await jobRepository.findByIdForUser(jobId, userId);
    if (!job) throw new ApiError(404, 'Job not found');
    if ([JOB_STATUS.COMPLETED, JOB_STATUS.CANCELLED].includes(job.status as any)) {
      throw new ApiError(400, `Cannot cancel a job already in '${job.status}' status`);
    }
    job.status = JOB_STATUS.CANCELLED;
    job.nextRunAt = undefined;
    await job.save();
    if (job.bullJobId) await removeQueuedJob(job.bullJobId);
    await jobLogRepository.create(job.id, JOB_LOG_EVENT.CANCELLED, 'Job cancelled by user');
    emitJobUpdated(job);
    return job;
  },

  async deleteJob(jobId: string, userId: string) {
    const job = await jobRepository.findByIdForUser(jobId, userId);
    if (!job) throw new ApiError(404, 'Job not found');
    if (job.status === JOB_STATUS.RUNNING) {
      throw new ApiError(400, 'Cannot delete a job that is currently running');
    }
    if (job.bullJobId) await removeQueuedJob(job.bullJobId).catch(() => undefined);
    await Promise.all([jobRepository.deleteById(jobId), jobLogRepository.deleteByJob(jobId)]);
    return { id: jobId };
  },

  async retryJob(jobId: string, userId: string) {
    const existing = await jobRepository.findByIdForUser(jobId, userId);
    if (!existing) throw new ApiError(404, 'Job not found');
    if (![JOB_STATUS.FAILED, JOB_STATUS.DEAD_LETTER].includes(existing.status as any)) {
      throw new ApiError(400, `Only failed/dead-letter jobs can be retried (current: ${existing.status})`);
    }

    const claimed = await jobRepository.claimForRetry(jobId, userId);
    if (!claimed) {
      throw new ApiError(409, 'Job is no longer eligible for retry');
    }

    let bullJobId: string;
    try {
      bullJobId = await retryQueuedJob({
        jobDocId: claimed.id,
        type: claimed.type,
        payload: claimed.payload,
        priority: claimed.priority,
        maxAttempts: claimed.maxAttempts,
        backoffType: claimed.backoffType,
        backoffDelayMs: claimed.backoffDelayMs,
      });
    } catch (err) {
      await jobRepository.revertRetry(claimed.id, claimed.status);
      throw err;
    }

    const updatedJob = (await jobRepository.markQueued(claimed.id, bullJobId)) ?? claimed;
    await jobLogRepository.create(claimed.id, JOB_LOG_EVENT.RETRY, 'Job manually retried');
    emitJobUpdated(updatedJob);
    return updatedJob;
  },
};
