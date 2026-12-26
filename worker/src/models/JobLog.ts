import { Schema, model, models, Document } from 'mongoose';

export interface IJobLog extends Document {
  job: Schema.Types.ObjectId;
  event: string;
  level?: string;
  message?: string;
  attempt?: number;
  workerId?: string;
  durationMs?: number;
  meta?: Record<string, unknown>;
  createdAt?: Date;
}

const jobLogSchema = new Schema<IJobLog>({
  job: { type: Schema.Types.ObjectId, ref: 'Job', required: true },
  event: { type: String, required: true },
  level: { type: String, default: 'info' },
  message: { type: String },
  attempt: { type: Number },
  workerId: { type: String },
  durationMs: { type: Number },
  meta: { type: Schema.Types.Mixed },
  createdAt: { type: Date, default: Date.now },
});

export const JobLog = models.JobLog || model<IJobLog>('JobLog', jobLogSchema);
