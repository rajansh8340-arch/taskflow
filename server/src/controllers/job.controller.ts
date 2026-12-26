import { Request, Response } from 'express';
import { asyncHandler } from '../utils/asyncHandler';
import { sendSuccess } from '../utils/ApiResponse';
import { jobService } from '../services/job.service';

export const jobController = {
  create: asyncHandler(async (req: Request, res: Response) => {
    const headerKey = req.header('idempotency-key')?.trim();
    const result = await jobService.createJob(req.user!.userId, {
      ...req.body,
      idempotencyKey: req.body.idempotencyKey ?? (headerKey || undefined),
    });
    sendSuccess(
      res,
      result.deduplicated ? 200 : 201,
      result.deduplicated ? 'Idempotent replay: existing job returned' : 'Job created',
      result.job
    );
  }),

  list: asyncHandler(async (req: Request, res: Response) => {
    const isAdmin = req.user!.role === 'admin';
    const result = await jobService.listJobs({
      ...req.query,
      userId: isAdmin ? (req.query.userId as string | undefined) : req.user!.userId,
      page: req.query.page ? Number(req.query.page) : undefined,
      limit: req.query.limit ? Number(req.query.limit) : undefined,
    } as any);
    sendSuccess(res, 200, 'Jobs fetched', result);
  }),

  listScheduled: asyncHandler(async (req: Request, res: Response) => {
    const isAdmin = req.user!.role === 'admin';
    const result = await jobService.listScheduledJobs(
      isAdmin ? (req.query.userId as string | undefined) : req.user!.userId,
      req.query.page ? Number(req.query.page) : undefined,
      req.query.limit ? Number(req.query.limit) : undefined
    );
    sendSuccess(res, 200, 'Scheduled jobs fetched', result);
  }),

  listDlq: asyncHandler(async (req: Request, res: Response) => {
    const isAdmin = req.user!.role === 'admin';
    const result = await jobService.listDlqJobs(
      isAdmin ? (req.query.userId as string | undefined) : req.user!.userId,
      req.query.search as string | undefined,
      req.query.page ? Number(req.query.page) : undefined,
      req.query.limit ? Number(req.query.limit) : undefined
    );
    sendSuccess(res, 200, 'Dead-letter jobs fetched', result);
  }),

  retryAllDlq: asyncHandler(async (req: Request, res: Response) => {
    const result = await jobService.retryAllDlq(req.user!.userId);
    sendSuccess(res, 200, `Requeued ${result.requeuedCount} dead-letter jobs`, result);
  }),

  getOne: asyncHandler(async (req: Request, res: Response) => {
    const result = await jobService.getJobWithLogs(
      req.params.id,
      req.user!.userId,
      req.user!.role === 'admin',
      {
        event: req.query.logEvent as string | undefined,
        level: req.query.logLevel as string | undefined,
        search: req.query.logSearch as string | undefined,
      }
    );
    sendSuccess(res, 200, 'Job fetched', result);
  }),

  update: asyncHandler(async (req: Request, res: Response) => {
    const job = await jobService.updateJob(req.params.id, req.user!.userId, req.body);
    sendSuccess(res, 200, 'Job updated', job);
  }),

  cancel: asyncHandler(async (req: Request, res: Response) => {
    const job = await jobService.cancelJob(req.params.id, req.user!.userId);
    sendSuccess(res, 200, 'Job cancelled', job);
  }),

  remove: asyncHandler(async (req: Request, res: Response) => {
    const result = await jobService.deleteJob(req.params.id, req.user!.userId);
    sendSuccess(res, 200, 'Job deleted', result);
  }),

  retry: asyncHandler(async (req: Request, res: Response) => {
    const job = await jobService.retryJob(req.params.id, req.user!.userId);
    sendSuccess(res, 200, 'Job requeued for retry', job);
  }),
};
