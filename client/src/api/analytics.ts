import { api } from './axiosClient';
import {
  AnalyticsOverview,
  AnalyticsRangeKey,
  AnalyticsTimeseries,
  DashboardStats,
  WorkerPerformanceRow,
  WorkerRecord,
} from '../types';

export interface AnalyticsFilterParams {
  range?: AnalyticsRangeKey;
  from?: string;
  to?: string;
}

export const analyticsApi = {
  dashboard: () => api.get<{ data: DashboardStats }>('/analytics/dashboard').then((r) => r.data.data),
  jobsPerDay: (days = 14) =>
    api.get<{ data: Array<{ _id: string; count: number }> }>('/analytics/jobs-per-day', { params: { days } }).then((r) => r.data.data),
  mostActiveWorker: () =>
    api.get<{ data: { _id: string; jobsHandled: number } | null }>('/analytics/most-active-worker').then((r) => r.data.data),
  overview: (params: AnalyticsFilterParams) =>
    api.get<{ data: AnalyticsOverview }>('/analytics/overview', { params }).then((r) => r.data.data),
  timeseries: (params: AnalyticsFilterParams) =>
    api.get<{ data: AnalyticsTimeseries }>('/analytics/timeseries', { params }).then((r) => r.data.data),
  workers: (params: AnalyticsFilterParams) =>
    api.get<{ data: WorkerPerformanceRow[] }>('/analytics/workers', { params }).then((r) => r.data.data),
  seedDemo: () =>
    api.post<{ data: { count: number } }>('/analytics/seed-demo').then((r) => r.data.data),
};

export const workersApi = {
  list: () => api.get<{ data: WorkerRecord[] }>('/workers').then((r) => r.data.data),
};
