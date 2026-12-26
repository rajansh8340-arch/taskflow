export type JobStatus =
  | 'pending'
  | 'scheduled'
  | 'queued'
  | 'running'
  | 'completed'
  | 'failed'
  | 'dead_letter'
  | 'cancelled';
export type JobPriority = 'critical' | 'high' | 'normal' | 'low';
export type BackoffType = 'exponential' | 'fixed';

export interface Job {
  _id: string;
  user: string;
  name?: string;
  type: string;
  payload: Record<string, unknown>;
  priority: JobPriority | 'medium';
  status: JobStatus;
  idempotencyKey?: string;
  attemptsMade: number;
  maxAttempts: number;
  backoffType?: BackoffType;
  backoffDelayMs?: number;
  result?: unknown;
  failReason?: string;
  lastFailedAt?: string;
  runAt?: string;
  nextRunAt?: string;
  workerId?: string;
  processingTimeMs?: number;
  createdAt: string;
  updatedAt: string;
}

export interface JobLogEntry {
  _id: string;
  job: string;
  event: string;
  level?: 'info' | 'warn' | 'error';
  message?: string;
  attempt?: number;
  workerId?: string;
  durationMs?: number;
  meta?: Record<string, unknown>;
  createdAt: string;
}

export interface WorkerRecentJob {
  _id: string;
  name?: string;
  type: string;
  status: JobStatus;
  processingTimeMs?: number;
  updatedAt: string;
}

export interface WorkerRecord {
  _id: string;
  workerId: string;
  status: 'online' | 'offline' | 'busy';
  health?: 'healthy' | 'degraded' | 'offline';
  currentJobId?: string | null;
  concurrency?: number;
  activeJobs?: number;
  host?: string;
  pid?: number;
  jobsProcessed: number;
  jobsFailed: number;
  lastHeartbeatAt: string;
  startedAt?: string;
  uptimeMs?: number;
  heartbeatAgeMs?: number;
  recentJobs?: WorkerRecentJob[];
}

export interface QueueHealth {
  name: string;
  paused: boolean;
  redisStatus: string;
  latencyMs: number;
  counts: {
    wait?: number;
    prioritized?: number;
    active?: number;
    delayed?: number;
    completed?: number;
    failed?: number;
    paused?: number;
  };
  mongoCounts: Record<string, number>;
}

export interface DashboardStats {
  pending: number;
  scheduled?: number;
  queued: number;
  running: number;
  completed: number;
  failed: number;
  deadLetter: number;
  cancelled?: number;
  totalJobs: number;
  successRate: number;
  avgProcessingTimeMs: number;
}

export type AnalyticsRangeKey = 'today' | '7d' | '30d' | 'custom';

export interface AnalyticsOverview {
  range: { key: AnalyticsRangeKey; start: string; end: string };
  totalJobs: number;
  completed: number;
  failed: number;
  deadLetter: number;
  running: number;
  queued: number;
  scheduled: number;
  cancelled: number;
  successRate: number;
  avgProcessingTimeMs: number;
  minProcessingTimeMs: number;
  maxProcessingTimeMs: number;
  throughputPerHour: number;
  priorityDistribution: {
    critical: number;
    high: number;
    normal: number;
    low: number;
  };
}

export interface AnalyticsTimeseries {
  granularity: 'hour' | 'day';
  range: { key: AnalyticsRangeKey; start: string; end: string };
  points: Array<{
    bucket: string;
    total: number;
    completed: number;
    failed: number;
    avgProcessingTimeMs: number;
  }>;
}

export interface WorkerPerformanceRow {
  workerId: string;
  jobsHandled: number;
  completed: number;
  failed: number;
  successRate: number;
  avgProcessingTimeMs: number;
}

export interface User {
  userId: string;
  role: 'user' | 'admin';
}

export interface PaginatedResult<T> {
  items: T[];
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}
