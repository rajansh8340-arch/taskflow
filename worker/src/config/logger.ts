import pino from 'pino';
import { env } from './env';

const isTest = env.NODE_ENV === 'test';

export const logger = pino({
  level: isTest ? 'silent' : env.LOG_LEVEL,
  transport: env.NODE_ENV === 'production' || isTest ? undefined : { target: 'pino-pretty' },
});
