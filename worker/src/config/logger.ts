import pino from 'pino';
import { env } from './env';

const isTest = env.NODE_ENV === 'test';

function canUsePrettyTransport(): boolean {
  if (env.NODE_ENV === 'production' || isTest) return false;
  try {
    require.resolve('pino-pretty');
    return true;
  } catch {
    return false;
  }
}

export const logger = pino({
  level: isTest ? 'silent' : env.LOG_LEVEL,
  transport: canUsePrettyTransport() ? { target: 'pino-pretty' } : undefined,
});
