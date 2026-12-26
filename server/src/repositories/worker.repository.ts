import { Worker } from '../models/Worker';
import { WorkerHeartbeatInput } from '../interfaces';
import { WORKER_STATUS } from '../constants';

export const workerRepository = {
  upsertHeartbeat({
    workerId,
    status,
    currentJobId,
    concurrency,
    activeJobs,
    host,
    pid,
  }: WorkerHeartbeatInput) {
    const setFields: Record<string, unknown> = {
      status,
      currentJobId: currentJobId ?? null,
      lastHeartbeatAt: new Date(),
    };
    if (concurrency !== undefined) setFields.concurrency = concurrency;
    if (activeJobs !== undefined) setFields.activeJobs = activeJobs;
    if (host !== undefined) setFields.host = host;
    if (pid !== undefined) setFields.pid = pid;

    return Worker.findOneAndUpdate(
      { workerId },
      { $set: setFields },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    );
  },
  incrementProcessed(workerId: string, failed: boolean) {
    return Worker.updateOne(
      { workerId },
      { $inc: failed ? { jobsFailed: 1 } : { jobsProcessed: 1 } }
    );
  },
  findAll() {
    return Worker.find().sort({ lastHeartbeatAt: -1 });
  },
  findOfflineWorkerIds() {
    return Worker.find({ status: WORKER_STATUS.OFFLINE }).distinct('workerId');
  },
  // Marks workers OFFLINE if they haven't sent a heartbeat within
  // `staleMs`. Called periodically by a lightweight interval in the API.
  markStaleWorkersOffline(staleMs: number) {
    const cutoff = new Date(Date.now() - staleMs);
    return Worker.updateMany(
      { lastHeartbeatAt: { $lt: cutoff }, status: { $ne: WORKER_STATUS.OFFLINE } },
      { $set: { status: WORKER_STATUS.OFFLINE, activeJobs: 0, currentJobId: null } }
    );
  },
};
