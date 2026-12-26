/**
 * Minimal Job schema mirror used by the worker process to read/write job
 * state directly in Mongo (same collection the API's Job model writes
 * to -- schemas must stay in sync; see README "Possible Improvements"
 * for promoting this to a real shared package).
 */
import { Schema, model, models, Document } from 'mongoose';

export interface IJob extends Document {
  user: Schema.Types.ObjectId;
  name?: string;
  type: string;
  payload: Record<string, unknown>;
  priority: string;
  status: string;
  bullJobId?: string;
  idempotencyKey?: string;
  attemptsMade: number;
  maxAttempts: number;
  backoffType?: 'exponential' | 'fixed';
  backoffDelayMs?: number;
  result?: unknown;
  failReason?: string;
  lastFailedAt?: Date;
  runAt?: Date;
  nextRunAt?: Date;
  startedAt?: Date;
  completedAt?: Date;
  workerId?: string;
  processingTimeMs?: number;
}

const jobSchema = new Schema<IJob>(
  {
    user: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    name: { type: String },
    type: { type: String, required: true },
    payload: { type: Schema.Types.Mixed, default: {} },
    priority: { type: String, default: 'normal' },
    status: { type: String, default: 'pending' },
    bullJobId: { type: String },
    idempotencyKey: { type: String },
    attemptsMade: { type: Number, default: 0 },
    maxAttempts: { type: Number, default: 5 },
    backoffType: { type: String, default: 'exponential' },
    backoffDelayMs: { type: Number, default: 2000 },
    result: { type: Schema.Types.Mixed },
    failReason: { type: String },
    lastFailedAt: { type: Date },
    runAt: { type: Date },
    nextRunAt: { type: Date },
    startedAt: { type: Date },
    completedAt: { type: Date },
    workerId: { type: String },
    processingTimeMs: { type: Number },
  },
  { timestamps: true }
);

// `models.Job ||` guards against OverwriteModelError if this module is
// ever hot-reloaded (tsx watch) within the same process.
export const Job = models.Job || model<IJob>('Job', jobSchema);
