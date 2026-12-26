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
import { JOB_PRIORITY, PRIORITY_WEIGHT, normalizePriority } from '../src/constants';
import { Job } from '../src/models/Job';
import { Worker } from '../src/models/Worker';
import { workerService } from '../src/services/worker.service';

const app = buildApp();

describe('Phase 1: Priorities, Idempotency, Backoff & Recovery', () => {
  let mongoServer: MongoMemoryServer | undefined;
  let agent: ReturnType<typeof request.agent>;
  let userId: string;

  beforeAll(async () => {
    mongoServer = await MongoMemoryServer.create({ instance: { launchTimeout: 30_000 } });
    await mongoose.connect(mongoServer.getUri());

    agent = request.agent(app);
    const res = await agent.post('/api/auth/register').send({
      name: 'Phase1 Tester',
      email: `phase1_${Date.now()}@example.com`,
      password: 'password123',
    });
    expect(res.status).toBe(201);
    const me = await agent.get('/api/auth/me');
    userId = me.body.data.userId;
  }, 120_000);

  beforeEach(() => {
    jest.clearAllMocks();
    mockEnqueueJob.mockResolvedValue('bull-p1-1');
    mockRemoveQueuedJob.mockResolvedValue(undefined);
    mockRetryQueuedJob.mockResolvedValue('bull-p1-retry');
  });

  afterAll(async () => {
    await mongoose.connection.close();
    if (mongoServer) await mongoServer.stop();
  });

  it('orders 4 priority weights strictly and normalizes legacy medium -> normal', () => {
    expect(PRIORITY_WEIGHT[JOB_PRIORITY.CRITICAL]).toBeLessThan(PRIORITY_WEIGHT[JOB_PRIORITY.HIGH]);
    expect(PRIORITY_WEIGHT[JOB_PRIORITY.HIGH]).toBeLessThan(PRIORITY_WEIGHT[JOB_PRIORITY.NORMAL]);
    expect(PRIORITY_WEIGHT[JOB_PRIORITY.NORMAL]).toBeLessThan(PRIORITY_WEIGHT[JOB_PRIORITY.LOW]);
    expect(normalizePriority('medium')).toBe(JOB_PRIORITY.NORMAL);
    expect(normalizePriority('critical')).toBe(JOB_PRIORITY.CRITICAL);
  });

  it('deduplicates job creation using Idempotency-Key header without double-enqueueing', async () => {
    const key = `idem-${Date.now()}`;
    const first = await agent
      .post('/api/jobs')
      .set('Idempotency-Key', key)
      .send({ type: 'send-email', name: 'Welcome Email', priority: 'critical', payload: { to: 'a@b.com' } });

    expect(first.status).toBe(201);
    expect(first.body.data.priority).toBe('critical');
    expect(first.body.data.name).toBe('Welcome Email');

    const second = await agent
      .post('/api/jobs')
      .set('Idempotency-Key', key)
      .send({ type: 'send-email', priority: 'critical', payload: { to: 'a@b.com' } });

    expect(second.status).toBe(200);
    expect(second.body.data._id).toBe(first.body.data._id);
    expect(mockEnqueueJob).toHaveBeenCalledTimes(1);
  });

  it('normalizes medium priority to normal and forwards configurable fixed backoff', async () => {
    const res = await agent.post('/api/jobs').send({
      type: 'webhook-dispatch',
      priority: 'medium',
      backoffType: 'fixed',
      backoffDelayMs: 1500,
      payload: { url: 'https://example.com' },
    });

    expect(res.status).toBe(201);
    expect(res.body.data.priority).toBe('normal');
    expect(res.body.data.backoffType).toBe('fixed');
    expect(res.body.data.backoffDelayMs).toBe(1500);
    expect(mockEnqueueJob).toHaveBeenCalledWith(
      expect.objectContaining({
        priority: 'normal',
        backoffType: 'fixed',
        backoffDelayMs: 1500,
      })
    );
  });

  it('supports searching by exact Job ID and job name', async () => {
    const res = await agent.post('/api/jobs').send({
      name: 'Monthly Billing Export',
      type: 'generate-report',
      priority: 'high',
      payload: {},
    });
    const jobId = res.body.data._id;

    const byId = await agent.get('/api/jobs').query({ search: jobId });
    expect(byId.status).toBe(200);
    expect(byId.body.data.items).toHaveLength(1);
    expect(byId.body.data.items[0]._id).toBe(jobId);

    const byName = await agent.get('/api/jobs').query({ search: 'Billing Export' });
    expect(byName.status).toBe(200);
    expect(byName.body.data.items.some((j: { _id: string }) => j._id === jobId)).toBe(true);
  });

  it('recovers jobs stuck in running status when their worker goes offline', async () => {
    await Worker.create({
      workerId: 'dead-worker-1',
      status: 'busy',
      lastHeartbeatAt: new Date(Date.now() - 30_000),
    });

    const stuckJob = await Job.create({
      user: userId,
      type: 'stuck-task',
      priority: 'normal',
      status: 'running',
      workerId: 'dead-worker-1',
      attemptsMade: 1,
      startedAt: new Date(Date.now() - 90_000),
    });

    await workerService.reconcileStaleState();

    const updated = await Job.findById(stuckJob._id);
    const updatedWorker = await Worker.findOne({ workerId: 'dead-worker-1' });
    expect(updated?.status).toBe('failed');
    expect(updated?.failReason).toMatch(/went offline/i);
    expect(updatedWorker?.status).toBe('offline');
  });
});
