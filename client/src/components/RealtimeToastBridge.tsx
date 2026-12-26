import { useQueryClient } from '@tanstack/react-query';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { useSocketEvent } from '../hooks/useSocket';
import { Job } from '../types';

export function RealtimeToastBridge() {
  const { user } = useAuth();
  const { addToast } = useToast();
  const queryClient = useQueryClient();

  useSocketEvent<Job>('job:completed', (job) => {
    if (!user) return;
    queryClient.invalidateQueries({ queryKey: ['dashboard-stats'] });
    queryClient.invalidateQueries({ queryKey: ['jobs'] });
    addToast({
      variant: 'success',
      title: `Completed: ${job.name || job.type}`,
      description: job.processingTimeMs != null ? `Finished in ${job.processingTimeMs}ms` : undefined,
    });
  });

  useSocketEvent<Job>('job:failed', (job) => {
    if (!user) return;
    queryClient.invalidateQueries({ queryKey: ['dashboard-stats'] });
    queryClient.invalidateQueries({ queryKey: ['jobs'] });
    queryClient.invalidateQueries({ queryKey: ['dlq-jobs'] });
    const isDlq = job.status === 'dead_letter';
    addToast({
      variant: isDlq ? 'error' : 'warning',
      title: isDlq ? `Moved to DLQ: ${job.name || job.type}` : `Retry scheduled: ${job.name || job.type}`,
      description: job.failReason || `Attempt ${job.attemptsMade}/${job.maxAttempts}`,
    });
  });

  useSocketEvent<{ paused?: boolean; cleaned?: number; status?: string }>('queue:updated', (payload) => {
    if (!user) return;
    queryClient.invalidateQueries({ queryKey: ['queue-health'] });
    if (typeof payload?.paused === 'boolean') {
      addToast({
        variant: payload.paused ? 'warning' : 'info',
        title: payload.paused ? 'Queue paused' : 'Queue resumed',
      });
    }
  });

  return null;
}
