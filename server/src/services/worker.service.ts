/**
 * PURPOSE: Handles worker heartbeats (called by worker processes over
 * HTTP or directly if colocated) and staleness detection for the
 * dashboard's "Workers Online" panel.
 */
import { workerRepository } from '../repositories/worker.repository';
import { jobLogRepository } from '../repositories/jobLog.repository';
import { Job } from '../models/Job';
import { WorkerHeartbeatInput } from '../interfaces';
import { emitJobFailed, emitJobUpdated, emitWorkerUpdated } from '../events/socket';
import { JOB_LOG_EVENT, JOB_LOG_LEVEL, JOB_STATUS } from '../constants';

const STALE_THRESHOLD_MS = 15_000; // no heartbeat in 15s -> considered offline
const STALE_JOB_THRESHOLD_MS = 60_000; // running job on offline worker > 60s -> recover

export const workerService = {
  async heartbeat(input: WorkerHeartbeatInput) {
    const worker = await workerRepository.upsertHeartbeat(input);
    emitWorkerUpdated(worker);
    return worker;
  },

  async reconcileStaleState() {
    await workerRepository.markStaleWorkersOffline(STALE_THRESHOLD_MS);
    const offlineIds = await workerRepository.findOfflineWorkerIds();
    if (!offlineIds.length) return;

    const cutoff = new Date(Date.now() - STALE_JOB_THRESHOLD_MS);
    const stuckJobs = await Job.find({
      status: JOB_STATUS.RUNNING,
      workerId: { $in: offlineIds },
      startedAt: { $lt: cutoff },
    });

    for (const job of stuckJobs) {
      const updated = await Job.findOneAndUpdate(
        { _id: job._id, status: JOB_STATUS.RUNNING },
        {
          $set: {
            status: JOB_STATUS.FAILED,
            failReason: `Worker ${job.workerId} went offline during execution`,
            lastFailedAt: new Date(),
          },
        },
        { new: true }
      );
      if (updated) {
        await jobLogRepository.create(
          updated.id,
          JOB_LOG_EVENT.RECOVERED,
          `Marked failed after worker ${updated.workerId} became offline`,
          { level: JOB_LOG_LEVEL.WARN, workerId: updated.workerId, attempt: updated.attemptsMade }
        );
        emitJobUpdated(updated);
        emitJobFailed(updated);
      }
    }
  },

  async listWorkers() {
    await workerService.reconcileStaleState();
    const workers = await workerRepository.findAll();
    const now = Date.now();

    const enriched = await Promise.all(
      workers.map(async (w) => {
        const heartbeatAgeMs = Math.max(0, now - w.lastHeartbeatAt.getTime());
        const isOffline = w.status === 'offline' || heartbeatAgeMs > STALE_THRESHOLD_MS;
        const isDegraded =
          !isOffline &&
          (heartbeatAgeMs > 8_000 || (w.jobsFailed > 0 && w.jobsFailed > w.jobsProcessed));
        const health = isOffline ? 'offline' : isDegraded ? 'degraded' : 'healthy';
        const uptimeMs = isOffline ? 0 : Math.max(0, now - w.startedAt.getTime());

        const recentJobs = await Job.find({ workerId: w.workerId })
          .sort({ updatedAt: -1 })
          .limit(3)
          .select('_id name type status processingTimeMs updatedAt');

        return {
          ...w.toObject(),
          health,
          uptimeMs,
          heartbeatAgeMs,
          recentJobs,
        };
      })
    );

    return enriched;
  },
};
