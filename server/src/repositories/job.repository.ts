/**
 * PURPOSE: All Mongo access for the Job collection, including the
 * search/filter/pagination query used by the dashboard.
 *
 * WHY BUILD THE FILTER OBJECT DYNAMICALLY
 * The dashboard lets users combine ANY subset of filters (status only,
 * status+priority, date range only, ...). Building the Mongo filter
 * conditionally (only adding keys that were actually provided) avoids
 * writing 2^n query variants by hand.
 */
import { FilterQuery, Types } from 'mongoose';
import { Job, IJob } from '../models/Job';
import { JobFilterQuery } from '../interfaces';
import { JOB_STATUS, JobStatus, normalizePriority } from '../constants';
import { ApiError } from '../utils/ApiError';

const ALLOWED_SORT_FIELDS = new Set([
  'createdAt',
  'updatedAt',
  'priority',
  'status',
  'type',
  'name',
  'attemptsMade',
  'processingTimeMs',
  'runAt',
  'lastFailedAt',
]);

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export const jobRepository = {
  create(data: Partial<IJob>) {
    return Job.create(data);
  },
  findById(id: string) {
    return Job.findById(id);
  },
  findByIdForUser(id: string, userId: string) {
    return Job.findOne({ _id: id, user: userId });
  },
  findByIdempotencyKey(userId: string, idempotencyKey: string) {
    return Job.findOne({ user: userId, idempotencyKey });
  },
  updateById(id: string, update: Partial<IJob>) {
    return Job.findByIdAndUpdate(id, update, { new: true });
  },
  async markQueued(id: string, bullJobId: string, targetStatus: JobStatus = JOB_STATUS.QUEUED) {
    const transitioned = await Job.findOneAndUpdate(
      { _id: id, status: JOB_STATUS.PENDING },
      { $set: { bullJobId, status: targetStatus } },
      { new: true }
    );
    if (transitioned) return transitioned;
    return Job.findByIdAndUpdate(id, { $set: { bullJobId } }, { new: true });
  },
  claimForRetry(id: string, userId: string) {
    return Job.findOneAndUpdate(
      { _id: id, user: userId, status: { $in: [JOB_STATUS.FAILED, JOB_STATUS.DEAD_LETTER] } },
      {
        $set: { status: JOB_STATUS.PENDING, attemptsMade: 0 },
        $unset: {
          failReason: 1,
          lastFailedAt: 1,
          nextRunAt: 1,
          startedAt: 1,
          completedAt: 1,
          result: 1,
          workerId: 1,
          processingTimeMs: 1,
        },
      },
      { new: false }
    );
  },
  revertRetry(id: string, previousStatus: JobStatus) {
    return Job.findByIdAndUpdate(id, { $set: { status: previousStatus } }, { new: true });
  },
  deleteById(id: string) {
    return Job.findByIdAndDelete(id);
  },

  async findWithFilters(filters: JobFilterQuery) {
    const query: FilterQuery<IJob> = {};

    if (filters.userId) {
      if (!Types.ObjectId.isValid(filters.userId)) {
        throw new ApiError(400, 'Invalid userId filter');
      }
      query.user = new Types.ObjectId(filters.userId);
    }
    if (filters.status) query.status = filters.status;
    if (filters.priority) {
      const normalized = normalizePriority(filters.priority);
      query.priority = normalized === 'normal' ? { $in: ['normal', 'medium'] } : normalized;
    }
    if (filters.type) query.type = filters.type;

    const trimmedSearch = filters.search?.trim();
    if (trimmedSearch) {
      if (Types.ObjectId.isValid(trimmedSearch)) {
        query._id = new Types.ObjectId(trimmedSearch);
      } else {
        const regex = { $regex: escapeRegex(trimmedSearch), $options: 'i' };
        query.$or = [{ type: regex }, { name: regex }];
      }
    }

    if (filters.from || filters.to) {
      query.createdAt = {};
      if (filters.from) {
        const fromDate = new Date(filters.from);
        if (Number.isNaN(fromDate.getTime())) throw new ApiError(400, 'Invalid "from" date filter');
        query.createdAt.$gte = fromDate;
      }
      if (filters.to) {
        const toRaw = filters.to.trim();
        const isDateOnly = /^\d{4}-\d{2}-\d{2}$/.test(toRaw);
        const toDate = new Date(isDateOnly ? `${toRaw}T23:59:59.999Z` : toRaw);
        if (Number.isNaN(toDate.getTime())) throw new ApiError(400, 'Invalid "to" date filter');
        query.createdAt.$lte = toDate;
      }
    }

    const page = filters.page && Number.isFinite(filters.page) && filters.page > 0 ? Math.floor(filters.page) : 1;
    const limit =
      filters.limit && Number.isFinite(filters.limit) && filters.limit > 0
        ? Math.min(Math.floor(filters.limit), 100)
        : 20;
    const sortBy = filters.sortBy && ALLOWED_SORT_FIELDS.has(filters.sortBy) ? filters.sortBy : 'createdAt';
    const sortOrder = filters.sortOrder === 'asc' ? 1 : -1;

    const [items, total] = await Promise.all([
      Job.find(query)
        .sort({ [sortBy]: sortOrder })
        .skip((page - 1) * limit)
        .limit(limit),
      Job.countDocuments(query),
    ]);

    return { items, page, limit, total, totalPages: Math.ceil(total / limit) };
  },

  async findScheduled(userId: string | undefined, page = 1, limit = 20) {
    const query: FilterQuery<IJob> = {
      status: JOB_STATUS.SCHEDULED,
    };
    if (userId) query.user = new Types.ObjectId(userId);
    const safePage = Math.max(1, Math.floor(page));
    const safeLimit = Math.min(100, Math.max(1, Math.floor(limit)));
    const [items, total] = await Promise.all([
      Job.find(query)
        .sort({ runAt: 1, createdAt: -1 })
        .skip((safePage - 1) * safeLimit)
        .limit(safeLimit),
      Job.countDocuments(query),
    ]);
    return { items, page: safePage, limit: safeLimit, total, totalPages: Math.ceil(total / safeLimit) };
  },

  async findDeadLetter(userId: string | undefined, search?: string, page = 1, limit = 20) {
    const query: FilterQuery<IJob> = {
      status: JOB_STATUS.DEAD_LETTER,
    };
    if (userId) query.user = new Types.ObjectId(userId);
    const trimmed = search?.trim();
    if (trimmed) {
      if (Types.ObjectId.isValid(trimmed)) {
        query._id = new Types.ObjectId(trimmed);
      } else {
        const regex = { $regex: escapeRegex(trimmed), $options: 'i' };
        query.$or = [{ type: regex }, { name: regex }, { failReason: regex }];
      }
    }
    const safePage = Math.max(1, Math.floor(page));
    const safeLimit = Math.min(100, Math.max(1, Math.floor(limit)));
    const [items, total] = await Promise.all([
      Job.find(query)
        .sort({ lastFailedAt: -1, updatedAt: -1 })
        .skip((safePage - 1) * safeLimit)
        .limit(safeLimit),
      Job.countDocuments(query),
    ]);
    return { items, page: safePage, limit: safeLimit, total, totalPages: Math.ceil(total / safeLimit) };
  },

  findAllDeadLetterForUser(userId?: string) {
    const query: FilterQuery<IJob> = { status: JOB_STATUS.DEAD_LETTER };
    if (userId) query.user = new Types.ObjectId(userId);
    return Job.find(query).sort({ lastFailedAt: -1 });
  },

  countByStatus(status: string) {
    return Job.countDocuments({ status });
  },

  // Used by analytics: average processing time across completed jobs.
  aggregateAvgProcessingTime() {
    return Job.aggregate([
      { $match: { status: 'completed', processingTimeMs: { $exists: true } } },
      { $group: { _id: null, avg: { $avg: '$processingTimeMs' } } },
    ]);
  },

  aggregateJobsPerDay(days: number) {
    const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
    return Job.aggregate([
      { $match: { createdAt: { $gte: since } } },
      {
        $group: {
          _id: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt' } },
          count: { $sum: 1 },
        },
      },
      { $sort: { _id: 1 } },
    ]);
  },

  aggregateMostActiveWorker() {
    return Job.aggregate([
      { $match: { workerId: { $exists: true, $ne: null } } },
      { $group: { _id: '$workerId', jobsHandled: { $sum: 1 } } },
      { $sort: { jobsHandled: -1 } },
      { $limit: 1 },
    ]);
  },
};
