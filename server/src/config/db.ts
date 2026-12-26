/**
 * PURPOSE: Owns the MongoDB connection lifecycle via Mongoose.
 *
 * WHY A SEPARATE FILE
 * Connection setup (retries, event listeners, graceful shutdown) is
 * infrastructure concern, not business logic. Keeping it isolated means
 * server.ts stays a thin composition root, and the worker process can
 * reuse this exact same module instead of duplicating connection code.
 *
 * INTERVIEW TALKING POINT
 * Why does the WORKER also need its own Mongo connection instead of
 * calling the API? Because workers run as an independent process/service
 * (see architecture doc) -- they read/write Job state directly for
 * performance and to avoid a synchronous HTTP hop on every job.
 */
import dns from 'dns';
import mongoose from 'mongoose';
import { env } from './env';
import { logger } from './logger';

export async function connectDB(): Promise<void> {
  mongoose.set('strictQuery', true);

  mongoose.connection.on('connected', () => logger.info('MongoDB connected'));
  mongoose.connection.on('error', (err) => logger.error({ err }, 'MongoDB connection error'));
  mongoose.connection.on('disconnected', () => logger.warn('MongoDB disconnected'));

  try {
    await mongoose.connect(env.MONGO_URI);
  } catch (err) {
    if (
      env.MONGO_URI.startsWith('mongodb+srv://') &&
      err instanceof Error &&
      /querySrv|ECONNREFUSED|ESERVFAIL|ETIMEOUT/i.test(err.message)
    ) {
      logger.warn('SRV DNS lookup failed with system resolver; retrying with public DNS servers');
      dns.setServers(['8.8.8.8', '1.1.1.1']);
      await mongoose.connect(env.MONGO_URI);
      return;
    }
    throw err;
  }
}

export async function disconnectDB(): Promise<void> {
  await mongoose.disconnect();
}
