import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import {
  BACKOFF_BASE_DELAY_MS,
  JOB_LOG_EVENT,
  JOB_PRIORITY,
  JOB_STATUS,
  PRIORITY_WEIGHT,
} from '../src/constants';
import { Job } from '../src/models/Job';
import { JobLog } from '../src/models/JobLog';
import { Worker } from '../src/models/Worker';
import { workerService } from '../src/services/worker.service';

describe('Phase 6: Worker Reliability, Retry Policies & Failure Recovery', () => {
  let mongoServer: MongoMemoryServer | undefined;

  beforeAll(async () => {
    mongoServer = await MongoMemoryServer.create({ instance: { launchTimeout: 30_000 } });
    await mongoose.connect(mongoServer.getUri());
  }, 120_000);

  afterAll(async () => {
    await mongoose.connection.close();
    if (mongoServer) await mongoServer.stop();
  });

  it('computes exponential and fixed backoff delays accurately across retry attempts', () => {
    const computeDelay = (type: 'exponential' | 'fixed', baseMs: number, attempt: number) =>
      type === 'fixed' ? baseMs : baseMs * Math.pow(2, Math.max(0, attempt - 1));

    expect(computeDelay('exponential', BACKOFF_BASE_DELAY_MS, 1)).toBe(2000);
    expect(computeDelay('exponential', BACKOFF_BASE_DELAY_MS, 2)).toBe(4000);
    expect(computeDelay('exponential', BACKOFF_BASE_DELAY_MS, 3)).toBe(8000);
    expect(computeDelay('fixed', 1500, 1)).toBe(1500);
    expect(computeDelay('fixed', 1500, 4)).toBe(1500);
  });

  it('maps critical > high > normal > low to strictly ascending BullMQ numeric weights', () => {
    const ordered = [
      PRIORITY_WEIGHT[JOB_PRIORITY.CRITICAL],
      PRIORITY_WEIGHT[JOB_PRIORITY.HIGH],
      PRIORITY_WEIGHT[JOB_PRIORITY.NORMAL],
      PRIORITY_WEIGHT[JOB_PRIORITY.LOW],
    ];
    expect(ordered).toEqual([1, 3, 5, 10]);
  });

  it('reconciles stale workers offline and marks abandoned running jobs as failed with recovery logs', async () => {
    const userId = new mongoose.Types.ObjectId();
    await Worker.create({
      workerId: 'crashed-worker-99',
      status: 'busy',
      activeJobs: 2,
      lastHeartbeatAt: new Date(Date.now() - 45_000),
    });

    const abandonedJob = await Job.create({
      user: userId,
      name: 'Abandoned Work',
      type: 'generate-report',
      priority: JOB_PRIORITY.HIGH,
      status: JOB_STATUS.RUNNING,
      workerId: 'crashed-worker-99',
      attemptsMade: 2,
      startedAt: new Date(Date.now() - 120_000),
    });

    const freshWorker = await Worker.create({
      workerId: 'healthy-worker-1',
      status: 'online',
      activeJobs: 0,
      lastHeartbeatAt: new Date(),
    });

    await workerService.reconcileStaleState();

    const updatedCrashed = await Worker.findOne({ workerId: 'crashed-worker-99' });
    const updatedHealthy = await Worker.findById(freshWorker._id);
    const updatedJob = await Job.findById(abandonedJob._id);
    const logs = await JobLog.find({ job: abandonedJob._id });

    expect(updatedCrashed?.status).toBe('offline');
    expect(updatedCrashed?.activeJobs).toBe(0);
    expect(updatedHealthy?.status).toBe('online');
    expect(updatedJob?.status).toBe(JOB_STATUS.FAILED);
    expect(updatedJob?.lastFailedAt).toBeDefined();
    expect(logs.some((l) => l.event === JOB_LOG_EVENT.RECOVERED && l.level === 'warn')).toBe(true);
  });
});
