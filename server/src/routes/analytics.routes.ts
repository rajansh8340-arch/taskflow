import { Router } from 'express';
import { analyticsController } from '../controllers/analytics.controller';
import { authenticate } from '../middlewares/auth.middleware';

const router = Router();
router.use(authenticate);

router.get('/dashboard', analyticsController.dashboard);
router.get('/jobs-per-day', analyticsController.jobsPerDay);
router.get('/most-active-worker', analyticsController.mostActiveWorker);
router.get('/overview', analyticsController.overview);
router.get('/timeseries', analyticsController.timeseries);
router.get('/workers', analyticsController.workers);
router.post('/seed-demo', analyticsController.seedDemo);

export default router;
