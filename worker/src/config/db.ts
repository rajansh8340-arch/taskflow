import dns from 'dns';
import mongoose from 'mongoose';
import { env } from './env';

export async function connectDB() {
  mongoose.set('strictQuery', true);
  try {
    await mongoose.connect(env.MONGO_URI);
  } catch (err) {
    if (
      env.MONGO_URI.startsWith('mongodb+srv://') &&
      err instanceof Error &&
      /querySrv|ECONNREFUSED|ESERVFAIL|ETIMEOUT/i.test(err.message)
    ) {
      dns.setServers(['8.8.8.8', '1.1.1.1']);
      await mongoose.connect(env.MONGO_URI);
      return;
    }
    throw err;
  }
}

export async function disconnectDB() {
  await mongoose.disconnect();
}
