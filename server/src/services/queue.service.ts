import { Job } from '../models/Job';
import { JobLog } from '../models/JobLog';
import { JOB_STATUS } from '../constants';
import { cleanQueue, getQueueHealth, pauseQueue, resumeQueue } from '../queues/queue';
import { jobService } from './job.service';
import { emitQueueUpdated, emitStatsUpdated } from '../events/socket';

export const queueService = {
  async getHealth() {
    const [bullmq, mongoCounts] = await Promise.all([
      getQueueHealth(),
      Job.aggregate([{ $group: { _id: '$status', count: { $sum: 1 } } }]),
    ]);

    const statusSummary: Record<string, number> = {};
    for (const row of mongoCounts) {
      statusSummary[row._id] = row.count;
    }

    return {
      ...bullmq,
      mongoCounts: statusSummary,
    };
  },

  async pause() {
    await pauseQueue();
    const health = await queueService.getHealth();
    emitQueueUpdated({ paused: true, health });
    return health;
  },

  async resume() {
    await resumeQueue();
    const health = await queueService.getHealth();
    emitQueueUpdated({ paused: false, health });
    return health;
  },

  async retryFailedJobs(userId: string, isAdmin: boolean) {
    const filter = {
      ...(isAdmin ? {} : { user: userId }),
      status: { $in: [JOB_STATUS.FAILED, JOB_STATUS.DEAD_LETTER] },
    };
    const jobs = await Job.find(filter).sort({ updatedAt: -1 });
    let retriedCount = 0;
    for (const job of jobs) {
      try {
        await jobService.retryJob(job.id, job.user.toString());
        retriedCount += 1;
      } catch {
        // Ignore concurrently claimed jobs
      }
    }
    emitStatsUpdated({ action: 'retry_failed', retriedCount });
    emitQueueUpdated({ action: 'retry_failed', retriedCount });
    return { retriedCount };
  },

  async cleanEligibleJobs(
    status: 'completed' | 'failed' | 'cancelled',
    olderThanMinutes: number,
    userId: string,
    isAdmin: boolean
  ) {
    const cutoff = olderThanMinutes > 0 ? new Date(Date.now() - olderThanMinutes * 60_000) : null;
    const query: Record<string, unknown> = {
      ...(isAdmin ? {} : { user: userId }),
      status,
    };
    if (cutoff) {
      query.updatedAt = { $lte: cutoff };
    }

    const matchingIds = await Job.find(query).distinct('_id');
    let deletedCount = 0;
    if (matchingIds.length > 0) {
      const [delRes] = await Promise.all([
        Job.deleteMany({ _id: { $in: matchingIds } }),
        JobLog.deleteMany({ job: { $in: matchingIds } }),
      ]);
      deletedCount = delRes.deletedCount ?? 0;
    }

    if (status === 'completed' || status === 'failed') {
      await cleanQueue(status, olderThanMinutes * 60_000).catch(() => []);
    }

    emitStatsUpdated({ action: 'cleaned', status, deletedCount });
    emitQueueUpdated({ action: 'cleaned', status, deletedCount });
    return { deletedCount, status };
  },
};
