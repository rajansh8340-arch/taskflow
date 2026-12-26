import { z } from 'zod';
import {
  BACKOFF_BASE_DELAY_MS,
  BACKOFF_TYPE,
  JOB_PRIORITY,
  PRIORITY_INPUT_VALUES,
  normalizePriority,
} from '../constants';

const prioritySchema = z
  .enum(PRIORITY_INPUT_VALUES)
  .transform((val) => normalizePriority(val));

export const createJobSchema = z.object({
  body: z.object({
    name: z.string().trim().min(1).max(140).optional(),
    type: z.string().trim().min(1).max(100),
    payload: z.record(z.unknown()).default({}),
    priority: prioritySchema.default(JOB_PRIORITY.NORMAL),
    delayMs: z.number().int().min(0).max(1000 * 60 * 60 * 24 * 30).optional(),
    runAt: z
      .string()
      .datetime({ offset: true })
      .or(z.string().refine((v) => !Number.isNaN(new Date(v).getTime()), 'Invalid runAt datetime'))
      .optional(),
    maxAttempts: z.number().int().min(1).max(10).optional(),
    backoffType: z.nativeEnum(BACKOFF_TYPE).default(BACKOFF_TYPE.EXPONENTIAL),
    backoffDelayMs: z.number().int().min(200).max(300_000).default(BACKOFF_BASE_DELAY_MS),
    idempotencyKey: z.string().trim().min(1).max(128).optional(),
  }),
});

export const jobIdParamSchema = z.object({
  params: z.object({
    id: z.string().regex(/^[a-fA-F0-9]{24}$/, 'Invalid job ID format'),
  }),
});

export const updateJobSchema = z.object({
  params: jobIdParamSchema.shape.params,
  body: z.object({
    name: z.string().trim().min(1).max(140).optional(),
    payload: z.record(z.unknown()).optional(),
    priority: prioritySchema.optional(),
    delayMs: z.number().int().min(0).max(1000 * 60 * 60 * 24 * 30).optional(),
    runAt: z
      .string()
      .refine((v) => !Number.isNaN(new Date(v).getTime()), 'Invalid runAt datetime')
      .optional(),
  }),
});
