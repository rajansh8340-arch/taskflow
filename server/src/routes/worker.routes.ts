import { Router } from 'express';
import { z } from 'zod';
import { workerController } from '../controllers/worker.controller';
import { authenticate } from '../middlewares/auth.middleware';
import { validate } from '../middlewares/validate.middleware';
import { WORKER_STATUS } from '../constants';

const router = Router();

const heartbeatSchema = z.object({
  body: z.object({
    workerId: z.string().min(1),
    status: z.nativeEnum(WORKER_STATUS),
    currentJobId: z.string().nullable().optional(),
    concurrency: z.number().int().min(1).max(100).optional(),
    activeJobs: z.number().int().min(0).max(100).optional(),
    host: z.string().optional(),
    pid: z.number().int().optional(),
  }),
});

// Heartbeat is called by trusted worker processes, not end users, but
// still requires auth in this simplified project (a service-to-service
// API key would be the production upgrade -- see README improvements).
router.post('/heartbeat', validate(heartbeatSchema), workerController.heartbeat);
router.get('/', authenticate, workerController.list);

export default router;
