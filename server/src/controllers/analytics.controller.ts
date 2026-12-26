import { Request, Response } from 'express';
import { asyncHandler } from '../utils/asyncHandler';
import { sendSuccess } from '../utils/ApiResponse';
import { analyticsService } from '../services/analytics.service';
import { ApiError } from '../utils/ApiError';
import { seedDemoDataForUser } from '../seeds/demoSeed';
import { emitStatsUpdated } from '../events/socket';

export const analyticsController = {
  dashboard: asyncHandler(async (_req: Request, res: Response) => {
    const stats = await analyticsService.getDashboardStats();
    sendSuccess(res, 200, 'Dashboard stats fetched', stats);
  }),

  jobsPerDay: asyncHandler(async (req: Request, res: Response) => {
    const days = req.query.days !== undefined ? Number(req.query.days) : 14;
    if (!Number.isInteger(days) || days < 1 || days > 365) {
      throw new ApiError(400, 'days must be an integer between 1 and 365');
    }
    const data = await analyticsService.getJobsPerDay(days);
    sendSuccess(res, 200, 'Jobs per day fetched', data);
  }),

  mostActiveWorker: asyncHandler(async (_req: Request, res: Response) => {
    const data = await analyticsService.getMostActiveWorker();
    sendSuccess(res, 200, 'Most active worker fetched', data);
  }),

  overview: asyncHandler(async (req: Request, res: Response) => {
    const data = await analyticsService.getOverview({
      range: req.query.range as string | undefined,
      from: req.query.from as string | undefined,
      to: req.query.to as string | undefined,
    });
    sendSuccess(res, 200, 'Analytics overview fetched', data);
  }),

  timeseries: asyncHandler(async (req: Request, res: Response) => {
    const data = await analyticsService.getTimeseries({
      range: req.query.range as string | undefined,
      from: req.query.from as string | undefined,
      to: req.query.to as string | undefined,
    });
    sendSuccess(res, 200, 'Analytics timeseries fetched', data);
  }),

  workers: asyncHandler(async (req: Request, res: Response) => {
    const data = await analyticsService.getWorkerPerformance({
      range: req.query.range as string | undefined,
      from: req.query.from as string | undefined,
      to: req.query.to as string | undefined,
    });
    sendSuccess(res, 200, 'Worker analytics fetched', data);
  }),

  seedDemo: asyncHandler(async (req: Request, res: Response) => {
    const created = await seedDemoDataForUser(req.user!.userId);
    emitStatsUpdated({ action: 'demo_seeded', count: created.length });
    sendSuccess(res, 201, `Seeded ${created.length} demo jobs`, { count: created.length });
  }),
};
