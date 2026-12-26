import { Request, Response } from 'express';
import { asyncHandler } from '../utils/asyncHandler';
import { sendSuccess } from '../utils/ApiResponse';
import { queueService } from '../services/queue.service';

export const queueController = {
  health: asyncHandler(async (_req: Request, res: Response) => {
    const health = await queueService.getHealth();
    sendSuccess(res, 200, 'Queue health fetched', health);
  }),

  pause: asyncHandler(async (_req: Request, res: Response) => {
    const health = await queueService.pause();
    sendSuccess(res, 200, 'Queue paused', health);
  }),

  resume: asyncHandler(async (_req: Request, res: Response) => {
    const health = await queueService.resume();
    sendSuccess(res, 200, 'Queue resumed', health);
  }),

  retryFailed: asyncHandler(async (req: Request, res: Response) => {
    const result = await queueService.retryFailedJobs(req.user!.userId, req.user!.role === 'admin');
    sendSuccess(res, 200, `Retried ${result.retriedCount} jobs`, result);
  }),

  clean: asyncHandler(async (req: Request, res: Response) => {
    const { status, olderThanMinutes } = req.body;
    const result = await queueService.cleanEligibleJobs(
      status,
      olderThanMinutes,
      req.user!.userId,
      req.user!.role === 'admin'
    );
    sendSuccess(res, 200, `Cleaned ${result.deletedCount} ${status} jobs`, result);
  }),
};
