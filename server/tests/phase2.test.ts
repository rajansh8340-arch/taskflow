import request from 'supertest';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';

const mockEnqueueJob = jest.fn();
const mockRemoveQueuedJob = jest.fn();
const mockRetryQueuedJob = jest.fn();

jest.mock('../src/queues/queue', () => ({
  enqueueJob: (...args: unknown[]) => mockEnqueueJob(...args),
  removeQueuedJob: (...args: unknown[]) => mockRemoveQueuedJob(...args),
  retryQueuedJob: (...args: unknown[]) => mockRetryQueuedJob(...args),
  closeQueue: jest.fn().mockResolvedValue(undefined),
}));

import { buildApp } from '../src/app';
import { Job } from '../src/models/Job';
import { JobLog } from '../src/models/JobLog';

const app = buildApp();

describe('Phase 2: Advanced Job Management, Scheduling, DLQ & Logs', () => {
  let mongoServer: MongoMemoryServer | undefined;
  let agent: ReturnType<typeof request.agent>;

  beforeAll(async () => {
    mongoServer = await MongoMemoryServer.create({ instance: { launchTimeout: 30_000 } });
    await mongoose.connect(mongoServer.getUri());

    agent = request.agent(app);
    const res = await agent.post('/api/auth/register').send({
      name: 'Phase2 Tester',
      email: `phase2_${Date.now()}@example.com`,
      password: 'password123',
    });
    expect(res.status).toBe(201);
  }, 120_000);

  beforeEach(() => {
    jest.clearAllMocks();
    mockEnqueueJob.mockResolvedValue('bull-p2-job');
    mockRemoveQueuedJob.mockResolvedValue(undefined);
    mockRetryQueuedJob.mockResolvedValue('bull-p2-retry');
  });

  afterAll(async () => {
    await mongoose.connection.close();
    if (mongoServer) await mongoServer.stop();
  });

  it('schedules, lists upcoming, reschedules, and cancels scheduled jobs', async () => {
    const runAt1 = new Date(Date.now() + 60 * 60_000).toISOString();
    const createRes = await agent.post('/api/jobs').send({
      name: 'Nightly Digest',
      type: 'send-email',
      priority: 'high',
      runAt: runAt1,
      payload: { segment: 'pro' },
    });

    expect(createRes.status).toBe(201);
    expect(createRes.body.data.status).toBe('scheduled');
    const jobId = createRes.body.data._id;

    const scheduledList = await agent.get('/api/jobs/scheduled');
    expect(scheduledList.status).toBe(200);
    expect(scheduledList.body.data.items.some((j: { _id: string }) => j._id === jobId)).toBe(true);

    const runAt2 = new Date(Date.now() + 2 * 60 * 60_000).toISOString();
    mockEnqueueJob.mockResolvedValueOnce('bull-p2-rescheduled');
    const patchRes = await agent.patch(`/api/jobs/${jobId}`).send({
      name: 'Nightly Digest v2',
      priority: 'critical',
      runAt: runAt2,
    });
    expect(patchRes.status).toBe(200);
    expect(patchRes.body.data.priority).toBe('critical');
    expect(patchRes.body.data.bullJobId).toBe('bull-p2-rescheduled');
    expect(mockRemoveQueuedJob).toHaveBeenCalledWith('bull-p2-job');

    const cancelRes = await agent.post(`/api/jobs/${jobId}/cancel`);
    expect(cancelRes.status).toBe(200);
    expect(cancelRes.body.data.status).toBe('cancelled');
  });

  it('lists and bulk-retries Dead Letter Queue jobs', async () => {
    const j1 = await agent.post('/api/jobs').send({ type: 'flaky-task', priority: 'normal', payload: { idx: 1 } });
    const j2 = await agent.post('/api/jobs').send({ type: 'webhook-dispatch', priority: 'high', payload: { idx: 2 } });

    await Job.updateMany(
      { _id: { $in: [j1.body.data._id, j2.body.data._id] } },
      { $set: { status: 'dead_letter', attemptsMade: 5, failReason: 'Timeout exceeded', lastFailedAt: new Date() } }
    );

    const dlqRes = await agent.get('/api/jobs/dlq').query({ search: 'Timeout' });
    expect(dlqRes.status).toBe(200);
    expect(dlqRes.body.data.items).toHaveLength(2);

    const bulkRes = await agent.post('/api/jobs/dlq/retry-all');
    expect(bulkRes.status).toBe(200);
    expect(bulkRes.body.data.requeuedCount).toBe(2);

    const afterDlq = await agent.get('/api/jobs/dlq');
    expect(afterDlq.body.data.items).toHaveLength(0);
  });

  it('supports date range filters, execution time sorting, and log search/level filtering', async () => {
    const jFast = await agent.post('/api/jobs').send({ type: 'fast-job', priority: 'normal', payload: {} });
    const jSlow = await agent.post('/api/jobs').send({ type: 'slow-job', priority: 'normal', payload: {} });

    await Job.findByIdAndUpdate(jFast.body.data._id, { status: 'completed', processingTimeMs: 120 });
    await Job.findByIdAndUpdate(jSlow.body.data._id, { status: 'completed', processingTimeMs: 1850 });

    await JobLog.create({
      job: jSlow.body.data._id,
      event: 'retry',
      level: 'warn',
      attempt: 1,
      workerId: 'worker-alpha',
      message: 'Transient timeout on upstream gateway',
    });

    const today = new Date().toISOString().slice(0, 10);
    const sorted = await agent
      .get('/api/jobs')
      .query({ from: today, to: today, sortBy: 'processingTimeMs', sortOrder: 'desc', status: 'completed' });
    expect(sorted.status).toBe(200);
    expect(sorted.body.data.items[0]._id).toBe(jSlow.body.data._id);

    const filteredLogs = await agent
      .get(`/api/jobs/${jSlow.body.data._id}`)
      .query({ logLevel: 'warn', logSearch: 'gateway' });
    expect(filteredLogs.status).toBe(200);
    expect(filteredLogs.body.data.logs).toHaveLength(1);
    expect(filteredLogs.body.data.logs[0].workerId).toBe('worker-alpha');
  });
});
