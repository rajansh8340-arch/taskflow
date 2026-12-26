/**
 * Live BullMQ + Redis integration verification script:
 * Tests priority ordering (critical before low), retry backoff -> failure,
 * and pause/resume semantics on an isolated temporary BullMQ queue.
 */
import assert from 'assert';
import { Queue, Worker } from 'bullmq';
import { getRedisOptions } from '../src/config/redis';
import { PRIORITY_WEIGHT } from '../src/constants';

async function main() {
  const queueName = `queueflow-e2e-${Date.now()}`;
  const connection = getRedisOptions();
  const queue = new Queue(queueName, { connection });
  const executionOrder: string[] = [];
  let retryAttempts = 0;

  await queue.pause();

  await queue.add('low-job', { label: 'low' }, { priority: PRIORITY_WEIGHT.low });
  await queue.add('critical-job', { label: 'critical' }, { priority: PRIORITY_WEIGHT.critical });
  await queue.add(
    'retry-job',
    { label: 'retry' },
    { priority: PRIORITY_WEIGHT.normal, attempts: 2, backoff: { type: 'fixed', delay: 250 } }
  );

  let workerDoneResolve!: () => void;
  const workerDone = new Promise<void>((resolve) => {
    workerDoneResolve = resolve;
  });

  let finishedEvents = 0;
  const worker = new Worker(
    queueName,
    async (job) => {
      if (job.name === 'retry-job') {
        retryAttempts += 1;
        throw new Error('Intentional retry test failure');
      }
      executionOrder.push(job.name);
      return { ok: true };
    },
    { connection, concurrency: 1 }
  );

  worker.on('completed', () => {
    finishedEvents += 1;
    if (finishedEvents >= 3) workerDoneResolve();
  });

  worker.on('failed', (job) => {
    if (job && job.attemptsMade >= 2) {
      finishedEvents += 1;
      if (finishedEvents >= 3) workerDoneResolve();
    }
  });

  await queue.resume();
  await Promise.race([
    workerDone,
    new Promise((_, reject) => setTimeout(() => reject(new Error('Live queue E2E timed out')), 20_000)),
  ]);

  assert.strictEqual(executionOrder[0], 'critical-job', `Expected critical-job first, got ${executionOrder.join(',')}`);
  assert.strictEqual(executionOrder[1], 'low-job', `Expected low-job second, got ${executionOrder.join(',')}`);
  assert.strictEqual(retryAttempts, 2, `Expected 2 attempts for retry-job, got ${retryAttempts}`);

  await worker.close();
  await queue.obliterate({ force: true });
  await queue.close();
  console.log('LIVE_QUEUE_E2E_PASSED:', { executionOrder, retryAttempts });
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error('LIVE_QUEUE_E2E_FAILED:', err);
    process.exit(1);
  });
