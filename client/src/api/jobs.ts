import { api } from './axiosClient';
import { BackoffType, Job, JobLogEntry, PaginatedResult, JobPriority } from '../types';

export interface JobFilters {
  status?: string;
  priority?: string;
  type?: string;
  search?: string;
  from?: string;
  to?: string;
  page?: number;
  limit?: number;
  sortBy?: string;
  sortOrder?: 'asc' | 'desc';
}

export interface CreateJobPayload {
  name?: string;
  type: string;
  payload: Record<string, unknown>;
  priority: JobPriority;
  delayMs?: number;
  runAt?: string;
  maxAttempts?: number;
  backoffType?: BackoffType;
  backoffDelayMs?: number;
  idempotencyKey?: string;
}

export interface UpdateJobPayload {
  name?: string;
  payload?: Record<string, unknown>;
  priority?: JobPriority;
  runAt?: string;
  delayMs?: number;
}

export interface LogFilterParams {
  logEvent?: string;
  logLevel?: string;
  logSearch?: string;
}

export const jobsApi = {
  list: (filters: JobFilters) =>
    api.get<{ data: PaginatedResult<Job> }>('/jobs', { params: filters }).then((r) => r.data.data),
  listScheduled: (params?: { page?: number; limit?: number }) =>
    api.get<{ data: PaginatedResult<Job> }>('/jobs/scheduled', { params }).then((r) => r.data.data),
  listDlq: (params?: { search?: string; page?: number; limit?: number }) =>
    api.get<{ data: PaginatedResult<Job> }>('/jobs/dlq', { params }).then((r) => r.data.data),
  retryAllDlq: () =>
    api.post<{ data: { requeuedCount: number } }>('/jobs/dlq/retry-all').then((r) => r.data.data),
  getOne: (id: string, logFilters?: LogFilterParams) =>
    api
      .get<{ data: { job: Job; logs: JobLogEntry[] } }>(`/jobs/${id}`, { params: logFilters })
      .then((r) => r.data.data),
  create: (input: CreateJobPayload) =>
    api.post<{ data: Job }>('/jobs', input).then((r) => r.data.data),
  update: (id: string, input: UpdateJobPayload) =>
    api.patch<{ data: Job }>(`/jobs/${id}`, input).then((r) => r.data.data),
  cancel: (id: string) => api.post<{ data: Job }>(`/jobs/${id}/cancel`).then((r) => r.data.data),
  retry: (id: string) => api.post<{ data: Job }>(`/jobs/${id}/retry`).then((r) => r.data.data),
  remove: (id: string) => api.delete(`/jobs/${id}`),
};
