import { FilterQuery } from 'mongoose';
import { IJobLog, JobLog } from '../models/JobLog';
import { JOB_LOG_LEVEL, JobLogEvent, JobLogLevel } from '../constants';

export interface CreateJobLogOptions {
  level?: JobLogLevel;
  attempt?: number;
  workerId?: string;
  durationMs?: number;
  meta?: Record<string, unknown>;
}

export interface JobLogFilter {
  event?: string;
  level?: string;
  search?: string;
}

export const jobLogRepository = {
  create(
    jobId: string,
    event: JobLogEvent,
    message?: string,
    metaOrOpts?: Record<string, unknown> | CreateJobLogOptions
  ) {
    const opts: CreateJobLogOptions =
      metaOrOpts &&
      ('level' in metaOrOpts ||
        'attempt' in metaOrOpts ||
        'workerId' in metaOrOpts ||
        'durationMs' in metaOrOpts ||
        'meta' in metaOrOpts)
        ? (metaOrOpts as CreateJobLogOptions)
        : { meta: metaOrOpts as Record<string, unknown> | undefined };

    return JobLog.create({
      job: jobId,
      event,
      level: opts.level ?? JOB_LOG_LEVEL.INFO,
      message,
      attempt: opts.attempt,
      workerId: opts.workerId,
      durationMs: opts.durationMs,
      meta: opts.meta,
    });
  },
  findByJob(jobId: string, filter?: JobLogFilter) {
    const query: FilterQuery<IJobLog> = { job: jobId };
    if (filter?.event) query.event = filter.event;
    if (filter?.level) query.level = filter.level;
    if (filter?.search?.trim()) {
      const escaped = filter.search.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      query.$or = [
        { message: { $regex: escaped, $options: 'i' } },
        { event: { $regex: escaped, $options: 'i' } },
        { workerId: { $regex: escaped, $options: 'i' } },
      ];
    }
    return JobLog.find(query).sort({ createdAt: 1 });
  },
  deleteByJob(jobId: string) {
    return JobLog.deleteMany({ job: jobId });
  },
};
