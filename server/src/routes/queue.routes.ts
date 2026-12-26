import { Router } from 'express';
import { z } from 'zod';
import { queueController } from '../controllers/queue.controller';
import { authenticate } from '../middlewares/auth.middleware';
import { validate } from '../middlewares/validate.middleware';

const cleanQueueSchema = z.object({
  body: z.object({
    status: z.enum(['completed', 'failed', 'cancelled']),
    olderThanMinutes: z.number().int().min(0).max(525_600).default(0),
  }),
});

const router = Router();
router.use(authenticate);

router.get('/health', queueController.health);
router.post('/pause', queueController.pause);
router.post('/resume', queueController.resume);
router.post('/retry-failed', queueController.retryFailed);
router.post('/clean', validate(cleanQueueSchema), queueController.clean);

export default router;
