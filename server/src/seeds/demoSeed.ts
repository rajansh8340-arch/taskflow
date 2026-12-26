import { connectDB, disconnectDB } from '../config/db';
import { User } from '../models/User';
import { Job } from '../models/Job';
import { JobLog } from '../models/JobLog';
import { Worker } from '../models/Worker';
import { logger } from '../config/logger';

export async function seedDemoDataForUser(userId: string) {
  const now = Date.now();
  const sampleSpecs = [
    { name: 'Welcome Email Batch', type: 'send-email', priority: 'critical', status: 'completed', ms: 340, daysAgo: 0, worker: 'demo-worker-1' },
    { name: 'Weekly Revenue PDF', type: 'generate-report', priority: 'high', status: 'completed', ms: 920, daysAgo: 1, worker: 'demo-worker-1' },
    { name: 'Stripe Invoice Webhook', type: 'webhook-dispatch', priority: 'normal', status: 'completed', ms: 480, daysAgo: 2, worker: 'demo-worker-2' },
    { name: 'Nightly Index Cleanup', type: 'cache-warmup', priority: 'low', status: 'completed', ms: 610, daysAgo: 3, worker: 'demo-worker-2' },
    { name: 'Partner Sync Retry', type: 'flaky-task', priority: 'high', status: 'dead_letter', ms: undefined, daysAgo: 1, worker: 'demo-worker-1', failReason: 'Upstream gateway returned HTTP 503 after 5 retries' },
    { name: 'Scheduled Digest', type: 'send-email', priority: 'normal', status: 'scheduled', ms: undefined, daysAgo: 0, runAtOffsetMs: 30 * 60_000 },
  ];

  const createdJobs = [];
  for (const spec of sampleSpecs) {
    const createdAt = new Date(now - spec.daysAgo * 86_400_000 - Math.floor(Math.random() * 3_600_000));
    const runAt = spec.runAtOffsetMs ? new Date(now + spec.runAtOffsetMs) : undefined;
    const job = await Job.create({
      user: userId,
      name: spec.name,
      type: spec.type,
      priority: spec.priority,
      status: spec.status,
      attemptsMade: spec.status === 'dead_letter' ? 5 : spec.status === 'completed' ? 1 : 0,
      maxAttempts: 5,
      workerId: spec.worker,
      processingTimeMs: spec.ms,
      failReason: spec.failReason,
      lastFailedAt: spec.status === 'dead_letter' ? createdAt : undefined,
      runAt,
      nextRunAt: runAt,
      payload: { seeded: true, type: spec.type },
      result: spec.status === 'completed' ? { ok: true, seeded: true } : undefined,
      createdAt,
      updatedAt: createdAt,
    });

    await JobLog.create({
      job: job._id,
      event: spec.status === 'scheduled' ? 'scheduled' : spec.status === 'dead_letter' ? 'failed' : 'completed',
      level: spec.status === 'dead_letter' ? 'error' : 'info',
      message: spec.failReason || `Demo job (${spec.status})`,
      workerId: spec.worker,
      durationMs: spec.ms,
      createdAt,
    });

    createdJobs.push(job);
  }

  return createdJobs;
}

async function runCliSeed() {
  await connectDB();
  let user = await User.findOne({ email: 'demo@queueflow.dev' });
  if (!user) {
    user = await User.create({
      name: 'QueueFlow Demo',
      email: 'demo@queueflow.dev',
      password: 'password123',
      role: 'admin',
    });
    logger.info('Created demo user demo@queueflow.dev (password: password123)');
  }

  await Worker.findOneAndUpdate(
    { workerId: 'demo-worker-1' },
    { $setOnInsert: { workerId: 'demo-worker-1', status: 'offline', jobsProcessed: 18, jobsFailed: 2, concurrency: 5 } },
    { upsert: true }
  );

  const created = await seedDemoDataForUser(user.id);
  logger.info(`Seeded ${created.length} demo jobs for demo@queueflow.dev`);
  await disconnectDB();
}

if (require.main === module) {
  runCliSeed().catch((err) => {
    logger.error({ err }, 'Seed failed');
    process.exit(1);
  });
}
