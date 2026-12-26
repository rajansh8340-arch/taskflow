import { Job } from '../models/Job';
import { jobRepository } from '../repositories/job.repository';
import { JOB_STATUS } from '../constants';
import { ApiError } from '../utils/ApiError';

export type AnalyticsRange = 'today' | '7d' | '30d' | 'custom';

export interface DateRangeInput {
  range?: string;
  from?: string;
  to?: string;
}

export function resolveAnalyticsRange({ range = '7d', from, to }: DateRangeInput) {
  const now = new Date();
  let start: Date;
  let end: Date = now;
  const normalizedRange: AnalyticsRange =
    range === 'today' || range === '7d' || range === '30d' || range === 'custom' ? range : '7d';

  if (normalizedRange === 'today') {
    start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 0, 0, 0, 0));
  } else if (normalizedRange === '30d') {
    start = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
  } else if (normalizedRange === 'custom') {
    if (!from || !to) {
      throw new ApiError(400, 'Both "from" and "to" dates are required for custom range');
    }
    start = new Date(from.trim());
    const toRaw = to.trim();
    const isDateOnly = /^\d{4}-\d{2}-\d{2}$/.test(toRaw);
    end = new Date(isDateOnly ? `${toRaw}T23:59:59.999Z` : toRaw);
    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
      throw new ApiError(400, 'Invalid custom date range');
    }
    if (start > end) {
      throw new ApiError(400, '"from" date must be earlier than or equal to "to" date');
    }
  } else {
    start = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
  }

  return { range: normalizedRange, start, end };
}

export const analyticsService = {
  async getDashboardStats() {
    const [pending, scheduled, queued, running, completed, failed, deadLetter, cancelled, avgAgg] =
      await Promise.all([
        jobRepository.countByStatus(JOB_STATUS.PENDING),
        jobRepository.countByStatus(JOB_STATUS.SCHEDULED),
        jobRepository.countByStatus(JOB_STATUS.QUEUED),
        jobRepository.countByStatus(JOB_STATUS.RUNNING),
        jobRepository.countByStatus(JOB_STATUS.COMPLETED),
        jobRepository.countByStatus(JOB_STATUS.FAILED),
        jobRepository.countByStatus(JOB_STATUS.DEAD_LETTER),
        jobRepository.countByStatus(JOB_STATUS.CANCELLED),
        jobRepository.aggregateAvgProcessingTime(),
      ]);

    const totalJobs = pending + scheduled + queued + running + completed + failed + deadLetter + cancelled;
    const finished = completed + failed + deadLetter;
    const successRate = finished > 0 ? Math.round((completed / finished) * 10000) / 100 : 0;

    return {
      pending,
      scheduled,
      queued,
      running,
      completed,
      failed,
      deadLetter,
      cancelled,
      totalJobs,
      successRate, // percentage
      avgProcessingTimeMs: avgAgg[0]?.avg ?? 0,
    };
  },

  async getJobsPerDay(days = 14) {
    return jobRepository.aggregateJobsPerDay(days);
  },

  async getMostActiveWorker() {
    const result = await jobRepository.aggregateMostActiveWorker();
    return result[0] ?? null;
  },

  async getOverview(input: DateRangeInput) {
    const { range, start, end } = resolveAnalyticsRange(input);
    const [statusAgg, priorityAgg, timingAgg] = await Promise.all([
      Job.aggregate([
        { $match: { createdAt: { $gte: start, $lte: end } } },
        { $group: { _id: '$status', count: { $sum: 1 } } },
      ]),
      Job.aggregate([
        { $match: { createdAt: { $gte: start, $lte: end } } },
        { $group: { _id: '$priority', count: { $sum: 1 } } },
      ]),
      Job.aggregate([
        {
          $match: {
            createdAt: { $gte: start, $lte: end },
            status: JOB_STATUS.COMPLETED,
            processingTimeMs: { $exists: true, $ne: null },
          },
        },
        {
          $group: {
            _id: null,
            avg: { $avg: '$processingTimeMs' },
            min: { $min: '$processingTimeMs' },
            max: { $max: '$processingTimeMs' },
          },
        },
      ]),
    ]);

    const statusCounts: Record<string, number> = {};
    for (const row of statusAgg) statusCounts[row._id] = row.count;

    const priorityDistribution = { critical: 0, high: 0, normal: 0, low: 0 };
    for (const row of priorityAgg) {
      if (row._id === 'critical') priorityDistribution.critical += row.count;
      else if (row._id === 'high') priorityDistribution.high += row.count;
      else if (row._id === 'low') priorityDistribution.low += row.count;
      else priorityDistribution.normal += row.count; // normal + legacy medium
    }

    const completed = statusCounts[JOB_STATUS.COMPLETED] ?? 0;
    const failed = statusCounts[JOB_STATUS.FAILED] ?? 0;
    const deadLetter = statusCounts[JOB_STATUS.DEAD_LETTER] ?? 0;
    const totalJobs = Object.values(statusCounts).reduce((a, b) => a + b, 0);
    const finished = completed + failed + deadLetter;
    const successRate = finished > 0 ? Math.round((completed / finished) * 10000) / 100 : 0;
    const hoursSpan = Math.max(1, (end.getTime() - start.getTime()) / 3_600_000);
    const throughputPerHour = Math.round((totalJobs / hoursSpan) * 100) / 100;

    return {
      range: { key: range, start: start.toISOString(), end: end.toISOString() },
      totalJobs,
      completed,
      failed,
      deadLetter,
      running: statusCounts[JOB_STATUS.RUNNING] ?? 0,
      queued: statusCounts[JOB_STATUS.QUEUED] ?? 0,
      scheduled: statusCounts[JOB_STATUS.SCHEDULED] ?? 0,
      cancelled: statusCounts[JOB_STATUS.CANCELLED] ?? 0,
      successRate,
      avgProcessingTimeMs: Math.round(timingAgg[0]?.avg ?? 0),
      minProcessingTimeMs: Math.round(timingAgg[0]?.min ?? 0),
      maxProcessingTimeMs: Math.round(timingAgg[0]?.max ?? 0),
      throughputPerHour,
      priorityDistribution,
    };
  },

  async getTimeseries(input: DateRangeInput) {
    const { range, start, end } = resolveAnalyticsRange(input);
    const spanHours = (end.getTime() - start.getTime()) / 3_600_000;
    const hourly = spanHours <= 48;
    const dateFormat = hourly ? '%Y-%m-%d %H:00' : '%Y-%m-%d';

    const rows = await Job.aggregate([
      { $match: { createdAt: { $gte: start, $lte: end } } },
      {
        $group: {
          _id: { $dateToString: { format: dateFormat, date: '$createdAt' } },
          total: { $sum: 1 },
          completed: {
            $sum: { $cond: [{ $eq: ['$status', JOB_STATUS.COMPLETED] }, 1, 0] },
          },
          failed: {
            $sum: {
              $cond: [{ $in: ['$status', [JOB_STATUS.FAILED, JOB_STATUS.DEAD_LETTER]] }, 1, 0],
            },
          },
          avgProcessingTimeMs: {
            $avg: {
              $cond: [
                {
                  $and: [
                    { $eq: ['$status', JOB_STATUS.COMPLETED] },
                    { $ne: ['$processingTimeMs', null] },
                  ],
                },
                '$processingTimeMs',
                null,
              ],
            },
          },
        },
      },
      { $sort: { _id: 1 } },
    ]);

    return {
      granularity: hourly ? ('hour' as const) : ('day' as const),
      range: { key: range, start: start.toISOString(), end: end.toISOString() },
      points: rows.map((r) => ({
        bucket: r._id,
        total: r.total,
        completed: r.completed,
        failed: r.failed,
        avgProcessingTimeMs: Math.round(r.avgProcessingTimeMs ?? 0),
      })),
    };
  },

  async getWorkerPerformance(input: DateRangeInput) {
    const { start, end } = resolveAnalyticsRange(input);
    const rows = await Job.aggregate([
      {
        $match: {
          createdAt: { $gte: start, $lte: end },
          workerId: { $exists: true, $ne: null },
        },
      },
      {
        $group: {
          _id: '$workerId',
          jobsHandled: { $sum: 1 },
          completed: {
            $sum: { $cond: [{ $eq: ['$status', JOB_STATUS.COMPLETED] }, 1, 0] },
          },
          failed: {
            $sum: {
              $cond: [{ $in: ['$status', [JOB_STATUS.FAILED, JOB_STATUS.DEAD_LETTER]] }, 1, 0],
            },
          },
          avgProcessingTimeMs: { $avg: '$processingTimeMs' },
        },
      },
      { $sort: { jobsHandled: -1 } },
    ]);

    return rows.map((r) => {
      const finished = r.completed + r.failed;
      return {
        workerId: r._id,
        jobsHandled: r.jobsHandled,
        completed: r.completed,
        failed: r.failed,
        successRate: finished > 0 ? Math.round((r.completed / finished) * 10000) / 100 : 0,
        avgProcessingTimeMs: Math.round(r.avgProcessingTimeMs ?? 0),
      };
    });
  },
};
