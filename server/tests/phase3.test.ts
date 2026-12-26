import request from 'supertest';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';

const mockGetQueueHealth = jest.fn();
const mockPauseQueue = jest.fn();
const mockResumeQueue = jest.fn();
const mockCleanQueue = jest.fn();
const mockRetryQueuedJob = jest.fn();

jest.mock('../src/queues/queue', () => ({
  enqueueJob: jest.fn().mockResolvedValue('bull-p3-1'),
  removeQueuedJob: jest.fn().mockResolvedValue(undefined),
  retryQueuedJob: (...args: unknown[]) => mockRetryQueuedJob(...args),
  getQueueHealth: (...args: unknown[]) => mockGetQueueHealth(...args),
  pauseQueue: (...args: unknown[]) => mockPauseQueue(...args),
  resumeQueue: (...args: unknown[]) => mockResumeQueue(...args),
  cleanQueue: (...args: unknown[]) => mockCleanQueue(...args),
  closeQueue: jest.fn().mockResolvedValue(undefined),
}));

import { buildApp } from '../src/app';
import { Job } from '../src/models/Job';
import { Worker } from '../src/models/Worker';

const app = buildApp();

describe('Phase 3: Queue Controls & Worker Monitoring', () => {
  let mongoServer: MongoMemoryServer | undefined;
  let agent: ReturnType<typeof request.agent>;
  let userId: string;

  beforeAll(async () => {
    mongoServer = await MongoMemoryServer.create({ instance: { launchTimeout: 30_000 } });
    await mongoose.connect(mongoServer.getUri());

    agent = request.agent(app);
    const res = await agent.post('/api/auth/register').send({
      name: 'Phase3 Tester',
      email: `phase3_${Date.now()}@example.com`,
      password: 'password123',
    });
    expect(res.status).toBe(201);
    const me = await agent.get('/api/auth/me');
    userId = me.body.data.userId;
  }, 120_000);

  beforeEach(() => {
    jest.clearAllMocks();
    mockGetQueueHealth.mockResolvedValue({
      name: 'jobs-queue',
      paused: false,
      redisStatus: 'connected',
      latencyMs: 4,
      counts: { wait: 2, prioritized: 1, active: 1, delayed: 0, completed: 5, failed: 1, paused: 0 },
    });
    mockPauseQueue.mockResolvedValue(undefined);
    mockResumeQueue.mockResolvedValue(undefined);
    mockCleanQueue.mockResolvedValue([]);
    mockRetryQueuedJob.mockResolvedValue('bull-p3-retry');
  });

  afterAll(async () => {
    await mongoose.connection.close();
    if (mongoServer) await mongoServer.stop();
  });

  it('fetches queue health, pauses, and resumes the queue', async () => {
    const health = await agent.get('/api/queue/health');
    expect(health.status).toBe(200);
    expect(health.body.data.redisStatus).toBe('connected');
    expect(health.body.data.counts.prioritized).toBe(1);

    mockGetQueueHealth.mockResolvedValueOnce({
      name: 'jobs-queue',
      paused: true,
      redisStatus: 'connected',
      latencyMs: 3,
      counts: { wait: 2, active: 0, delayed: 0, completed: 5, failed: 1, paused: 2 },
    });
    const pauseRes = await agent.post('/api/queue/pause');
    expect(pauseRes.status).toBe(200);
    expect(pauseRes.body.data.paused).toBe(true);
    expect(mockPauseQueue).toHaveBeenCalledTimes(1);

    const resumeRes = await agent.post('/api/queue/resume');
    expect(resumeRes.status).toBe(200);
    expect(mockResumeQueue).toHaveBeenCalledTimes(1);
  });

  it('retries failed jobs and cleans eligible completed jobs without touching running jobs', async () => {
    await Job.create([
      { user: userId, type: 'failed-one', priority: 'normal', status: 'failed', attemptsMade: 1 },
      { user: userId, type: 'done-one', priority: 'normal', status: 'completed', attemptsMade: 1 },
      { user: userId, type: 'active-one', priority: 'normal', status: 'running', attemptsMade: 1 },
    ]);

    const retryRes = await agent.post('/api/queue/retry-failed');
    expect(retryRes.status).toBe(200);
    expect(retryRes.body.data.retriedCount).toBe(1);

    const badClean = await agent.post('/api/queue/clean').send({ status: 'running', olderThanMinutes: 0 });
    expect(badClean.status).toBe(400);

    const cleanRes = await agent.post('/api/queue/clean').send({ status: 'completed', olderThanMinutes: 0 });
    expect(cleanRes.status).toBe(200);
    expect(cleanRes.body.data.deletedCount).toBe(1);
    expect(mockCleanQueue).toHaveBeenCalledWith('completed', 0);

    const runningLeft = await Job.countDocuments({ user: userId, status: 'running' });
    expect(runningLeft).toBe(1);
  });

  it('enriches worker monitoring list with health, uptime, and recent processing activity', async () => {
    await Worker.create({
      workerId: 'worker-healthy-1',
      status: 'online',
      concurrency: 5,
      activeJobs: 1,
      host: 'node-1',
      pid: 4242,
      jobsProcessed: 12,
      jobsFailed: 1,
      startedAt: new Date(Date.now() - 120_000),
      lastHeartbeatAt: new Date(),
    });

    await Job.create({
      user: userId,
      name: 'Recent Worker Job',
      type: 'send-email',
      priority: 'high',
      status: 'completed',
      workerId: 'worker-healthy-1',
      processingTimeMs: 320,
    });

    const workersRes = await agent.get('/api/workers');
    expect(workersRes.status).toBe(200);
    const w = workersRes.body.data.find((x: { workerId: string }) => x.workerId === 'worker-healthy-1');
    expect(w).toBeDefined();
    expect(w.health).toBe('healthy');
    expect(w.uptimeMs).toBeGreaterThan(100_000);
    expect(w.recentJobs).toHaveLength(1);
    expect(w.recentJobs[0].name).toBe('Recent Worker Job');
  });
});
