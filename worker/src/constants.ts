// Mirrors server/src/constants.ts. In a real monorepo these would live in
// the `shared/` package and be imported by both services (see shared/
// folder + README "Possible Improvements" for why we didn't wire up a
// full TS project-reference monorepo here -- kept simple on purpose for
// an SDE-level project).
export const JOB_STATUS = {
  PENDING: 'pending',
  SCHEDULED: 'scheduled',
  QUEUED: 'queued',
  RUNNING: 'running',
  COMPLETED: 'completed',
  FAILED: 'failed',
  DEAD_LETTER: 'dead_letter',
  CANCELLED: 'cancelled',
} as const;

export const JOB_LOG_EVENT = {
  CREATED: 'created',
  SCHEDULED: 'scheduled',
  RESCHEDULED: 'rescheduled',
  QUEUED: 'queued',
  STARTED: 'started',
  RETRY: 'retry',
  COMPLETED: 'completed',
  FAILED: 'failed',
  CANCELLED: 'cancelled',
  RECOVERED: 'recovered',
} as const;

export const JOB_LOG_LEVEL = {
  INFO: 'info',
  WARN: 'warn',
  ERROR: 'error',
} as const;

export const WORKER_STATUS = {
  ONLINE: 'online',
  OFFLINE: 'offline',
  BUSY: 'busy',
} as const;

export const QUEUE_NAMES = { JOBS: 'jobs-queue' } as const;

export const REALTIME_CHANNEL = 'queueflow:realtime';

export const BACKOFF_BASE_DELAY_MS = 2000;

export const SOCKET_EVENTS = {
  JOB_UPDATED: 'job:updated',
  JOB_COMPLETED: 'job:completed',
  JOB_FAILED: 'job:failed',
  WORKER_UPDATED: 'worker:updated',
  STATS_UPDATED: 'stats:updated',
};
