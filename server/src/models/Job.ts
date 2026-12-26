/**
 * PURPOSE: The core domain entity -- a unit of work submitted by a user.
 *
 * WHY MONGO IS THE SOURCE OF TRUTH, NOT REDIS/BULLMQ
 * BullMQ's job data lives in Redis and is optimized for queueing
 * (ephemeral, fast, gets trimmed/removed after completion). It is NOT a
 * good system of record for "show me every job a user ever submitted,
 * filterable and paginated" -- that's a query workload Mongo is built
 * for. So: BullMQ owns SCHEDULING, Mongo owns HISTORY/STATE. The Job
 * document's `bullJobId` field links the two.
 *
 * WHY DENORMALIZE priority/status here (also present in BullMQ)
 * Reads (dashboard, filters, analytics) vastly outnumber writes, and
 * they hit Mongo, not Redis. Keeping status in Mongo means the dashboard
 * never needs to query Redis directly.
 *
 * INDEXES
 * - { user: 1, status: 1 } supports "my jobs filtered by status" (the
 *   most common dashboard query) as a single index scan.
 * - { createdAt: -1 } supports default recency sorting.
 * - { type: 1 }, { priority: 1 } support filter dropdowns.
 */
import { Schema, model, Document, Types } from 'mongoose';
import {
  BACKOFF_BASE_DELAY_MS,
  BACKOFF_TYPE,
  BackoffType,
  JOB_PRIORITY,
  JOB_STATUS,
  JobPriority,
  JobStatus,
  PRIORITY_INPUT_VALUES,
} from '../constants';

export interface IJob extends Document {
  _id: Types.ObjectId;
  user: Types.ObjectId;
  name?: string;
  type: string;
  payload: Record<string, unknown>;
  priority: JobPriority | 'medium';
  status: JobStatus;
  bullJobId?: string;
  idempotencyKey?: string;
  attemptsMade: number;
  maxAttempts: number;
  backoffType: BackoffType;
  backoffDelayMs: number;
  result?: unknown;
  failReason?: string;
  lastFailedAt?: Date;
  runAt?: Date; // for scheduled / delayed jobs
  nextRunAt?: Date; // next scheduled run or retry timestamp
  startedAt?: Date;
  completedAt?: Date;
  workerId?: string;
  processingTimeMs?: number;
  createdAt: Date;
  updatedAt: Date;
}

const jobSchema = new Schema<IJob>(
  {
    user: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    name: { type: String, trim: true, maxlength: 140, index: true },
    type: { type: String, required: true, trim: true, index: true },
    payload: { type: Schema.Types.Mixed, default: {} },
    priority: {
      type: String,
      enum: PRIORITY_INPUT_VALUES,
      default: JOB_PRIORITY.NORMAL,
      index: true,
    },
    status: {
      type: String,
      enum: Object.values(JOB_STATUS),
      default: JOB_STATUS.PENDING,
      index: true,
    },
    bullJobId: { type: String, index: true },
    idempotencyKey: { type: String, trim: true, maxlength: 128 },
    attemptsMade: { type: Number, default: 0 },
    maxAttempts: { type: Number, default: 5 },
    backoffType: {
      type: String,
      enum: Object.values(BACKOFF_TYPE),
      default: BACKOFF_TYPE.EXPONENTIAL,
    },
    backoffDelayMs: { type: Number, default: BACKOFF_BASE_DELAY_MS },
    result: { type: Schema.Types.Mixed },
    failReason: { type: String },
    lastFailedAt: { type: Date, index: true },
    runAt: { type: Date, index: true },
    nextRunAt: { type: Date },
    startedAt: { type: Date },
    completedAt: { type: Date },
    workerId: { type: String, index: true },
    processingTimeMs: { type: Number },
  },
  { timestamps: true }
);

jobSchema.index({ user: 1, status: 1, createdAt: -1 });
jobSchema.index({ createdAt: -1 });
jobSchema.index({ type: 'text' }); // enables $text search by job type
jobSchema.index(
  { user: 1, idempotencyKey: 1 },
  { unique: true, partialFilterExpression: { idempotencyKey: { $type: 'string' } } }
);

export const Job = model<IJob>('Job', jobSchema);
