import { Router } from 'express';
import { jobController } from '../controllers/job.controller';
import { authenticate } from '../middlewares/auth.middleware';
import { validate } from '../middlewares/validate.middleware';
import { createJobSchema, updateJobSchema, jobIdParamSchema } from '../validators/job.validator';

const router = Router();
router.use(authenticate);

/**
 * @openapi
 * /api/jobs:
 *   post:
 *     summary: Create (enqueue) a new job
 *     tags: [Jobs]
 *   get:
 *     summary: List jobs with filtering, search, sort, pagination
 *     tags: [Jobs]
 */
router.post('/', validate(createJobSchema), jobController.create);
router.get('/', jobController.list);
router.get('/scheduled', jobController.listScheduled);
router.get('/dlq', jobController.listDlq);
router.post('/dlq/retry-all', jobController.retryAllDlq);
router.get('/:id', validate(jobIdParamSchema), jobController.getOne);
router.patch('/:id', validate(updateJobSchema), jobController.update);
router.post('/:id/cancel', validate(jobIdParamSchema), jobController.cancel);
router.post('/:id/retry', validate(jobIdParamSchema), jobController.retry);
router.delete('/:id', validate(jobIdParamSchema), jobController.remove);

export default router;
