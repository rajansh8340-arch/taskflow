/**
 * PURPOSE: App-wide structured logger.
 *
 * WHY PINO (over console.log or Winston)
 * - Pino is one of the fastest Node loggers (JSON, low overhead, async).
 * - Structured (JSON) logs are machine-parseable -> easy to ship to
 *   ELK/Datadog/CloudWatch and query ("show me all logs where jobId=X").
 * - console.log is fine for a script, not for a service: no levels, no
 *   structure, no way to turn down verbosity in prod without code changes.
 *
 * INTERVIEW TALKING POINT
 * Structured logging + correlation IDs (see pino-http reqId) is how you
 * debug a distributed system in production without SSH-ing into a box.
 */
import pino from 'pino';
import { env } from './env';

const isTest = env.NODE_ENV === 'test';

function canUsePrettyTransport(): boolean {
  if (env.isProd || isTest) return false;
  try {
    require.resolve('pino-pretty');
    return true;
  } catch {
    return false;
  }
}

export const logger = pino({
  level: isTest ? 'silent' : env.LOG_LEVEL,
  transport: canUsePrettyTransport()
    ? { target: 'pino-pretty', options: { colorize: true, translateTime: 'HH:MM:ss' } }
    : undefined,
});
