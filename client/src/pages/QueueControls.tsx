import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import clsx from 'clsx';
import { queueApi } from '../api/queue';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { StatCard } from '../components/StatCard';
import { StatCardSkeleton } from '../components/Skeleton';
import { useSocketEvent } from '../hooks/useSocket';

type PendingAction =
  | { kind: 'pause' }
  | { kind: 'retry-failed' }
  | { kind: 'clean'; status: 'completed' | 'failed' | 'cancelled'; olderThanMinutes: number }
  | null;

export default function QueueControls() {
  const queryClient = useQueryClient();
  const [cleanStatus, setCleanStatus] = useState<'completed' | 'failed' | 'cancelled'>('completed');
  const [cleanAgeMin, setCleanAgeMin] = useState(0);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [confirmAction, setConfirmAction] = useState<PendingAction>(null);

  const { data: health, isLoading, isError } = useQuery({
    queryKey: ['queue-health'],
    queryFn: queueApi.health,
    refetchInterval: 8000,
  });

  const invalidateAll = () => {
    queryClient.invalidateQueries({ queryKey: ['queue-health'] });
    queryClient.invalidateQueries({ queryKey: ['dashboard-stats'] });
    queryClient.invalidateQueries({ queryKey: ['jobs'] });
  };

  useSocketEvent('queue:updated', invalidateAll);
  useSocketEvent('stats:updated', invalidateAll);

  const pauseMutation = useMutation({
    mutationFn: () => queueApi.pause(),
    onSuccess: () => {
      setFeedback({ type: 'ok', text: 'Queue paused. Workers will stop pulling new jobs.' });
      setConfirmAction(null);
      invalidateAll();
    },
    onError: (err: any) => {
      setFeedback({ type: 'err', text: err?.response?.data?.message || 'Failed to pause queue' });
      setConfirmAction(null);
    },
  });

  const resumeMutation = useMutation({
    mutationFn: () => queueApi.resume(),
    onSuccess: () => {
      setFeedback({ type: 'ok', text: 'Queue resumed. Waiting jobs are now eligible for processing.' });
      invalidateAll();
    },
    onError: (err: any) => {
      setFeedback({ type: 'err', text: err?.response?.data?.message || 'Failed to resume queue' });
    },
  });

  const retryFailedMutation = useMutation({
    mutationFn: () => queueApi.retryFailed(),
    onSuccess: (res) => {
      setFeedback({ type: 'ok', text: `Requeued ${res.retriedCount} failed/dead-letter jobs.` });
      setConfirmAction(null);
      invalidateAll();
    },
    onError: (err: any) => {
      setFeedback({ type: 'err', text: err?.response?.data?.message || 'Failed to retry jobs' });
      setConfirmAction(null);
    },
  });

  const cleanMutation = useMutation({
    mutationFn: ({ status, olderThanMinutes }: { status: 'completed' | 'failed' | 'cancelled'; olderThanMinutes: number }) =>
      queueApi.clean(status, olderThanMinutes),
    onSuccess: (res) => {
      setFeedback({ type: 'ok', text: `Cleaned ${res.deletedCount} ${res.status} jobs from queue & history.` });
      setConfirmAction(null);
      invalidateAll();
    },
    onError: (err: any) => {
      setFeedback({ type: 'err', text: err?.response?.data?.message || 'Failed to clean jobs' });
      setConfirmAction(null);
    },
  });

  const busy =
    pauseMutation.isPending ||
    resumeMutation.isPending ||
    retryFailedMutation.isPending ||
    cleanMutation.isPending;

  const confirmDialogConfig = (() => {
    if (!confirmAction) return null;
    if (confirmAction.kind === 'pause') {
      return {
        title: 'Pause BullMQ Queue?',
        description: 'Workers will finish currently active jobs and stop picking up waiting or delayed jobs until resumed.',
        confirmLabel: 'Pause Queue',
        destructive: true,
        onConfirm: () => pauseMutation.mutate(),
      };
    }
    if (confirmAction.kind === 'retry-failed') {
      return {
        title: 'Retry All Failed & DLQ Jobs?',
        description: 'This resets attempts and re-enqueues all eligible failed and dead-letter jobs.',
        confirmLabel: 'Retry All',
        destructive: false,
        onConfirm: () => retryFailedMutation.mutate(),
      };
    }
    return {
      title: `Clean Eligible "${confirmAction.status}" Jobs?`,
      description: `This permanently deletes ${confirmAction.status} job records${
        confirmAction.olderThanMinutes > 0 ? ` older than ${confirmAction.olderThanMinutes} minutes` : ''
      } and their logs.`,
      confirmLabel: 'Clean Jobs',
      destructive: true,
      onConfirm: () =>
        cleanMutation.mutate({
          status: confirmAction.status,
          olderThanMinutes: confirmAction.olderThanMinutes,
        }),
    };
  })();

  return (
    <div className="mx-auto max-w-6xl px-6 py-10">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-semibold">Queue Controls & Health</h1>
          <p className="mt-1 text-sm text-muted">
            Inspect BullMQ Redis queue state, pause/resume consumption, and run maintenance tasks.
          </p>
        </div>

        {health && (
          <div className="flex items-center gap-3">
            <span
              className={clsx(
                'inline-flex items-center gap-2 rounded-full border px-3 py-1 font-mono text-xs uppercase',
                health.paused
                  ? 'border-accent2/40 bg-accent2/10 text-accent2'
                  : 'border-accent/40 bg-accent/10 text-accent'
              )}
            >
              <span className={clsx('h-2 w-2 rounded-full', health.paused ? 'bg-accent2' : 'animate-pulse bg-accent')} />
              {health.paused ? 'Queue Paused' : 'Queue Active'}
            </span>
            {health.paused ? (
              <button
                disabled={busy}
                onClick={() => resumeMutation.mutate()}
                className="rounded-lg bg-accent px-4 py-2 text-sm font-medium text-on-accent hover:bg-accent/90 disabled:opacity-50"
              >
                Resume Queue
              </button>
            ) : (
              <button
                disabled={busy}
                onClick={() => setConfirmAction({ kind: 'pause' })}
                className="rounded-lg border border-accent2/40 bg-accent2/10 px-4 py-2 text-sm font-medium text-accent2 hover:bg-accent2/20 disabled:opacity-50"
              >
                Pause Queue
              </button>
            )}
          </div>
        )}
      </div>

      {feedback && (
        <div
          className={clsx(
            'mt-5 rounded-xl border px-4 py-3 text-sm',
            feedback.type === 'ok'
              ? 'border-accent/30 bg-accent/10 text-accent'
              : 'border-danger/30 bg-danger/10 text-danger'
          )}
        >
          {feedback.text}
        </div>
      )}

      {isLoading && (
        <div className="mt-6">
          <StatCardSkeleton count={4} />
        </div>
      )}
      {isError && (
        <div className="mt-8 rounded-xl border border-danger/30 bg-danger/10 p-8 text-center text-sm text-danger">
          Unable to read queue health. Verify Redis connectivity.
        </div>
      )}

      {health && (
        <>
          <div className="mt-6 grid grid-cols-2 gap-4 sm:grid-cols-4">
            <StatCard label="Redis Status" value={health.redisStatus.toUpperCase()} accent />
            <StatCard label="Redis Ping" value={`${health.latencyMs}ms`} />
            <StatCard
              label="Redis Waiting"
              value={(health.counts.wait ?? 0) + (health.counts.prioritized ?? 0)}
              hint={`${health.counts.prioritized ?? 0} prioritized`}
            />
            <StatCard label="Redis Active / Delayed" value={`${health.counts.active ?? 0} / ${health.counts.delayed ?? 0}`} />
          </div>

          <div className="mt-8 grid grid-cols-1 gap-6 lg:grid-cols-2">
            <div className="rounded-2xl border border-border bg-surface p-6">
              <h2 className="font-display text-lg font-semibold">Bulk Recovery</h2>
              <p className="mt-1 text-sm text-muted">
                Re-enqueue all failed and dead-letter jobs with reset attempt counters.
              </p>
              <div className="mt-4 flex items-center justify-between rounded-xl border border-border bg-surface2/50 p-4">
                <div>
                  <p className="text-xs font-mono uppercase text-muted">Eligible Jobs</p>
                  <p className="mt-1 font-display text-2xl font-semibold">
                    {(health.mongoCounts.failed ?? 0) + (health.mongoCounts.dead_letter ?? 0)}
                  </p>
                </div>
                <button
                  disabled={busy || ((health.mongoCounts.failed ?? 0) + (health.mongoCounts.dead_letter ?? 0)) === 0}
                  onClick={() => setConfirmAction({ kind: 'retry-failed' })}
                  className="rounded-lg bg-accent px-4 py-2 text-sm font-medium text-on-accent hover:bg-accent/90 disabled:opacity-40"
                >
                  Retry Failed Jobs
                </button>
              </div>
            </div>

            <div className="rounded-2xl border border-border bg-surface p-6">
              <h2 className="font-display text-lg font-semibold">Clean Eligible Jobs</h2>
              <p className="mt-1 text-sm text-muted">
                Purge finished, failed, or cancelled job records from MongoDB and BullMQ Redis.
              </p>
              <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
                <select
                  value={cleanStatus}
                  onChange={(e) => setCleanStatus(e.target.value as 'completed' | 'failed' | 'cancelled')}
                  className="rounded-lg border border-border bg-surface2 px-3 py-2 text-sm"
                >
                  <option value="completed">Completed ({health.mongoCounts.completed ?? 0})</option>
                  <option value="failed">Failed ({health.mongoCounts.failed ?? 0})</option>
                  <option value="cancelled">Cancelled ({health.mongoCounts.cancelled ?? 0})</option>
                </select>
                <select
                  value={cleanAgeMin}
                  onChange={(e) => setCleanAgeMin(Number(e.target.value))}
                  className="rounded-lg border border-border bg-surface2 px-3 py-2 text-sm"
                >
                  <option value={0}>All eligible</option>
                  <option value={60}>Older than 1h</option>
                  <option value={1440}>Older than 24h</option>
                  <option value={10080}>Older than 7d</option>
                </select>
                <button
                  disabled={busy}
                  onClick={() =>
                    setConfirmAction({
                      kind: 'clean',
                      status: cleanStatus,
                      olderThanMinutes: cleanAgeMin,
                    })
                  }
                  className="rounded-lg border border-danger/40 bg-danger/10 px-4 py-2 text-sm font-medium text-danger hover:bg-danger/20 disabled:opacity-50"
                >
                  Clean Jobs
                </button>
              </div>
            </div>
          </div>
        </>
      )}

      {confirmDialogConfig && (
        <ConfirmDialog
          open={Boolean(confirmDialogConfig)}
          title={confirmDialogConfig.title}
          description={confirmDialogConfig.description}
          confirmLabel={confirmDialogConfig.confirmLabel}
          destructive={confirmDialogConfig.destructive}
          busy={busy}
          onCancel={() => setConfirmAction(null)}
          onConfirm={confirmDialogConfig.onConfirm}
        />
      )}
    </div>
  );
}
