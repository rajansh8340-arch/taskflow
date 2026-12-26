import { api } from './axiosClient';
import { QueueHealth } from '../types';

export const queueApi = {
  health: () => api.get<{ data: QueueHealth }>('/queue/health').then((r) => r.data.data),
  pause: () => api.post<{ data: QueueHealth }>('/queue/pause').then((r) => r.data.data),
  resume: () => api.post<{ data: QueueHealth }>('/queue/resume').then((r) => r.data.data),
  retryFailed: () =>
    api.post<{ data: { retriedCount: number } }>('/queue/retry-failed').then((r) => r.data.data),
  clean: (status: 'completed' | 'failed' | 'cancelled', olderThanMinutes: number) =>
    api
      .post<{ data: { deletedCount: number; status: string } }>('/queue/clean', {
        status,
        olderThanMinutes,
      })
      .then((r) => r.data.data),
};
