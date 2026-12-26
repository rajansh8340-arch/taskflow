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

describe('Jobs, Workers, and Analytics API', () => {
  let mongoServer: MongoMemoryServer | undefined;
  let agent: ReturnType<typeof request.agent>;

  beforeAll(async () => {
    mongoServer = await MongoMemoryServer.create({ instance: { launchTimeout: 30_000 } });
    await mongoose.connect(mongoServer.getUri());

    agent = request.agent(app);
    const res = await agent.post('/api/auth/register').send({
      name: 'Job Tester',
      email: `jobs_${Date.now()}@example.com`,
      password: 'password123',
    });
    expect(res.status).toBe(201);
  }, 120_000);

  beforeEach(() => {
    jest.clearAllMocks();
    mockEnqueueJob.mockResolvedValue('bull-job-1');
    mockRemoveQueuedJob.mockResolvedValue(undefined);
    mockRetryQueuedJob.mockResolvedValue('bull-job-retry-1');
  });

  afterAll(async () => {
    await mongoose.connection.close();
    if (mongoServer) await mongoServer.stop();
  });

  it('rejects unauthenticated access to /api/jobs', async () => {
    const res = await request(app).get('/api/jobs');
    expect(res.status).toBe(401);
  });

  it('creates, searches by substring, fetches details, cancels, and deletes a job', async () => {
    const createRes = await agent.post('/api/jobs').send({
      type: 'flaky-task',
      payload: { target: 'user@example.com' },
      priority: 'high',
      maxAttempts: 3,
    });

    expect(createRes.status).toBe(201);
    const jobId = createRes.body.data._id;
    expect(createRes.body.data.status).toBe('queued');
    expect(createRes.body.data.bullJobId).toBe('bull-job-1');

    // Partial substring search should match 'flaky-task'
    const searchRes = await agent.get('/api/jobs').query({ search: 'flak' });
    expect(searchRes.status).toBe(200);
    expect(searchRes.body.data.items).toHaveLength(1);
    expect(searchRes.body.data.items[0]._id).toBe(jobId);

    const detailRes = await agent.get(`/api/jobs/${jobId}`);
    expect(detailRes.status).toBe(200);
    expect(detailRes.body.data.logs.map((l: { event: string }) => l.event)).toEqual([
      'created',
      'queued',
    ]);

    const cancelRes = await agent.post(`/api/jobs/${jobId}/cancel`);
    expect(cancelRes.status).toBe(200);
    expect(cancelRes.body.data.status).toBe('cancelled');

    const deleteRes = await agent.delete(`/api/jobs/${jobId}`);
    expect(deleteRes.status).toBe(200);

    const logsLeft = await JobLog.countDocuments({ job: jobId });
    expect(logsLeft).toBe(0);
  });

  it('does not overwrite running status if worker starts before createJob finishes', async () => {
    mockEnqueueJob.mockImplementationOnce(async ({ jobDocId }: { jobDocId: string }) => {
      await Job.findByIdAndUpdate(jobDocId, { status: 'running', attemptsMade: 1 });
      return 'bull-fast-job';
    });

    const res = await agent.post('/api/jobs').send({
      type: 'fast-task',
      payload: {},
      priority: 'medium',
    });

    expect(res.status).toBe(201);
    expect(res.body.data.status).toBe('running');
    expect(res.body.data.bullJobId).toBe('bull-fast-job');
  });

  it('resets stale fields atomically when retrying a dead_letter job', async () => {
    const createRes = await agent.post('/api/jobs').send({
      type: 'flaky-task',
      payload: { step: 1 },
      priority: 'medium',
    });
    const jobId = createRes.body.data._id;

    await Job.findByIdAndUpdate(jobId, {
      status: 'dead_letter',
      attemptsMade: 5,
      failReason: 'Simulated failure',
      workerId: 'worker-1',
      processingTimeMs: 420,
      startedAt: new Date(),
    });

    const retryRes = await agent.post(`/api/jobs/${jobId}/retry`);
    expect(retryRes.status).toBe(200);
    expect(retryRes.body.data.status).toBe('queued');
    expect(retryRes.body.data.attemptsMade).toBe(0);
    expect(retryRes.body.data.failReason).toBeUndefined();
    expect(retryRes.body.data.workerId).toBeUndefined();
    expect(retryRes.body.data.processingTimeMs).toBeUndefined();
  });

  it('returns 400 instead of 500 for invalid IDs and invalid query params', async () => {
    const badIdRes = await agent.get('/api/jobs/not-a-valid-id');
    expect(badIdRes.status).toBe(400);

    const missingId = new mongoose.Types.ObjectId().toString();
    const notFoundRes = await agent.get(`/api/jobs/${missingId}`);
    expect(notFoundRes.status).toBe(404);

    const badDateRes = await agent.get('/api/jobs').query({ from: 'not-a-date' });
    expect(badDateRes.status).toBe(400);

    const badDaysRes = await agent.get('/api/analytics/jobs-per-day').query({ days: 'abc' });
    expect(badDaysRes.status).toBe(400);
  });

  it('validates worker heartbeats and fetches dashboard analytics', async () => {
    const badHb = await request(app).post('/api/workers/heartbeat').send({});
    expect(badHb.status).toBe(400);

    const goodHb = await request(app).post('/api/workers/heartbeat').send({
      workerId: 'worker-test-1',
      status: 'online',
      currentJobId: null,
    });
    expect(goodHb.status).toBe(200);

    const workersRes = await agent.get('/api/workers');
    expect(workersRes.status).toBe(200);
    expect(workersRes.body.data[0].workerId).toBe('worker-test-1');

    const statsRes = await agent.get('/api/analytics/dashboard');
    expect(statsRes.status).toBe(200);
    expect(typeof statsRes.body.data.totalJobs).toBe('number');
  });
});
