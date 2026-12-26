import request from 'supertest';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';

jest.mock('../src/queues/queue', () => ({
  enqueueJob: jest.fn().mockResolvedValue('bull-p4-1'),
  removeQueuedJob: jest.fn().mockResolvedValue(undefined),
  retryQueuedJob: jest.fn().mockResolvedValue('bull-p4-retry'),
  closeQueue: jest.fn().mockResolvedValue(undefined),
}));

import { buildApp } from '../src/app';
import { Job } from '../src/models/Job';

const app = buildApp();

describe('Phase 4: Analytics & Reports', () => {
  let mongoServer: MongoMemoryServer | undefined;
  let agent: ReturnType<typeof request.agent>;
  let userId: string;

  beforeAll(async () => {
    mongoServer = await MongoMemoryServer.create({ instance: { launchTimeout: 30_000 } });
    await mongoose.connect(mongoServer.getUri());

    agent = request.agent(app);
    const res = await agent.post('/api/auth/register').send({
      name: 'Phase4 Tester',
      email: `phase4_${Date.now()}@example.com`,
      password: 'password123',
    });
    const me = await agent.get('/api/auth/me');
    userId = me.body.data.userId;

    const now = new Date();
    const tenDaysAgo = new Date(Date.now() - 10 * 24 * 60 * 60 * 1000);

    await Job.create([
      {
        user: userId,
        type: 'send-email',
        priority: 'critical',
        status: 'completed',
        workerId: 'w-1',
        processingTimeMs: 300,
        createdAt: now,
      },
      {
        user: userId,
        type: 'generate-report',
        priority: 'medium', // legacy priority should fold into normal
        status: 'completed',
        workerId: 'w-1',
        processingTimeMs: 700,
        createdAt: now,
      },
      {
        user: userId,
        type: 'flaky-task',
        priority: 'low',
        status: 'dead_letter',
        workerId: 'w-2',
        createdAt: now,
      },
      {
        user: userId,
        type: 'old-task',
        priority: 'high',
        status: 'completed',
        workerId: 'w-2',
        processingTimeMs: 400,
        createdAt: tenDaysAgo,
      },
    ]);
  }, 120_000);

  afterAll(async () => {
    await mongoose.connection.close();
    if (mongoServer) await mongoServer.stop();
  });

  it('computes overview metrics, priority distribution, and date ranges', async () => {
    const todayRes = await agent.get('/api/analytics/overview').query({ range: 'today' });
    expect(todayRes.status).toBe(200);
    expect(todayRes.body.data.totalJobs).toBe(3);
    expect(todayRes.body.data.completed).toBe(2);
    expect(todayRes.body.data.deadLetter).toBe(1);
    expect(todayRes.body.data.avgProcessingTimeMs).toBe(500);
    expect(todayRes.body.data.priorityDistribution).toEqual({
      critical: 1,
      high: 0,
      normal: 1,
      low: 1,
    });

    const thirtyRes = await agent.get('/api/analytics/overview').query({ range: '30d' });
    expect(thirtyRes.status).toBe(200);
    expect(thirtyRes.body.data.totalJobs).toBe(4);
    expect(thirtyRes.body.data.priorityDistribution.high).toBe(1);
  });

  it('returns timeseries buckets and worker performance', async () => {
    const tsRes = await agent.get('/api/analytics/timeseries').query({ range: 'today' });
    expect(tsRes.status).toBe(200);
    expect(tsRes.body.data.granularity).toBe('hour');
    expect(tsRes.body.data.points.length).toBeGreaterThan(0);

    const wpRes = await agent.get('/api/analytics/workers').query({ range: '30d' });
    expect(wpRes.status).toBe(200);
    const w1 = wpRes.body.data.find((w: { workerId: string }) => w.workerId === 'w-1');
    expect(w1.jobsHandled).toBe(2);
    expect(w1.successRate).toBe(100);
    expect(w1.avgProcessingTimeMs).toBe(500);
  });

  it('rejects invalid custom date range with 400', async () => {
    const bad = await agent
      .get('/api/analytics/overview')
      .query({ range: 'custom', from: '2026-12-20', to: '2026-12-10' });
    expect(bad.status).toBe(400);
  });
});
