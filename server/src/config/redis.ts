/**
 * PURPOSE: Shared Redis connection factory for BullMQ (queue + worker) and
 * for any ad-hoc caching.
 *
 * WHY A FACTORY FUNCTION INSTEAD OF ONE SHARED CLIENT
 * BullMQ recommends separate ioredis connections per Queue/Worker/QueueEvents
 * instance rather than sharing one, because each maintains its own blocking
 * commands (e.g. BRPOPLPUSH-style blocking reads for the worker). Sharing one
 * connection across a blocking consumer and a producer can deadlock or starve
 * requests. `maxRetriesPerRequest: null` is REQUIRED by BullMQ workers so
 * that ioredis doesn't give up and throw during long blocking calls.
 *
 * INTERVIEW TALKING POINT
 * This is a classic "shared nothing where it matters" pattern: cheap to
 * create a new logical connection, expensive to have contention.
 */
import IORedis, { RedisOptions } from 'ioredis';
import { env } from './env';

export function getRedisOptions(): RedisOptions {
  if (env.REDIS_URL) {
    const parsed = new URL(env.REDIS_URL);
    const dbMatch = parsed.pathname.match(/^\/(\d+)$/);
    return {
      host: parsed.hostname,
      port: parsed.port ? Number(parsed.port) : 6379,
      username: parsed.username ? decodeURIComponent(parsed.username) : undefined,
      password: parsed.password ? decodeURIComponent(parsed.password) : undefined,
      db: dbMatch ? Number(dbMatch[1]) : undefined,
      tls: parsed.protocol === 'rediss:' ? {} : undefined,
      maxRetriesPerRequest: null, // required by BullMQ
      enableReadyCheck: false,
    };
  }

  return {
    host: env.REDIS_HOST,
    port: env.REDIS_PORT,
    username: env.REDIS_USERNAME,
    password: env.REDIS_PASSWORD,
    tls: env.REDIS_TLS ? {} : undefined,
    maxRetriesPerRequest: null, // required by BullMQ
    enableReadyCheck: false,
  };
}

export function createRedisConnection(): IORedis {
  return new IORedis(getRedisOptions());
}
