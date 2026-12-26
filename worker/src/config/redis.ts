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
      maxRetriesPerRequest: null,
      enableReadyCheck: false,
    };
  }

  return {
    host: env.REDIS_HOST,
    port: env.REDIS_PORT,
    username: env.REDIS_USERNAME,
    password: env.REDIS_PASSWORD,
    tls: env.REDIS_TLS ? {} : undefined,
    maxRetriesPerRequest: null,
    enableReadyCheck: false,
  };
}

export function createRedisConnection(): IORedis {
  return new IORedis(getRedisOptions());
}
