/**
 * PURPOSE: The main dashboard -- stat cards, throughput chart, worker status,
 * and a live recent-jobs feed that updates in realtime via Socket.IO.
 */
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { analyticsApi, workersApi } from '../api/analytics';
import { jobsApi } from '../api/jobs';
import { StatCard } from '../components/StatCard';
import { StatCardSkeleton } from '../components/Skeleton';
import { Badge } from '../components/Badge';
import { useToast } from '../context/ToastContext';
import { useSocketEvent } from '../hooks/useSocket';
import { JobPriority } from '../types';

const DEMO_BURST: Array<{ type: string; priority: JobPriority; payload: Record<string, unknown>; maxAttempts?: number }> = [
  { type: 'send-email', priority: 'critical', payload: { to: 'alerts@queueflow.dev', subject: 'Critical alert' }, maxAttempts: 3 },
  { type: 'generate-report', priority: 'high', payload: { format: 'pdf', rows: 2400 }, maxAttempts: 3 },
  { type: 'webhook-dispatch', priority: 'normal', payload: { url: 'https://api.example.com/hook', event: 'invoice.paid' }, maxAttempts: 4 },
  { type: 'flaky-task', priority: 'normal', payload: { batch: 'demo-burst', check: 'transient-retry' }, maxAttempts: 5 },
  { type: 'cache-warmup', priority: 'low', payload: { region: 'us-east-1', keys: 120 }, maxAttempts: 3 },
];

function buildLastNDays(days: number, rows: Array<{ _id: string; count: number }>) {
  const counts = new Map(rows.map((r) => [r._id, r.count]));
  const result: Array<{ date: string; label: string; count: number }> = [];
  const now = new Date();
  for (let i = days - 1; i >= 0; i--) {
    const d = new Date(now.getTime() - i * 86_400_000);
    const iso = d.toISOString().slice(0, 10);
    result.push({
      date: iso,
      label: iso.slice(5),
      count: counts.get(iso) ?? 0,
    });
  }
  return result;
}

function formatRelativeTime(isoDate: string): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - new Date(isoDate).getTime()) / 1000));
  if (diffSec < 60) return `${diffSec}s ago`;
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  return `${Math.floor(diffSec / 3600)}h ago`;
}

export default function Dashboard() {
  const queryClient = useQueryClient();
  const { addToast } = useToast();
  const [burstError, setBurstError] = useState<string | null>(null);

  const { data: stats, isLoading: loadingStats } = useQuery({
    queryKey: ['dashboard-stats'],
    queryFn: analyticsApi.dashboard,
  });
  const { data: perDay } = useQuery({ queryKey: ['jobs-per-day'], queryFn: () => analyticsApi.jobsPerDay(14) });
  const { data: topWorker } = useQuery({ queryKey: ['most-active-worker'], queryFn: analyticsApi.mostActiveWorker });
  const { data: workers } = useQuery({ queryKey: ['workers'], queryFn: workersApi.list, refetchInterval: 10000 });
  const { data: recentJobs } = useQuery({
    queryKey: ['jobs', 'recent'],
    queryFn: () => jobsApi.list({ page: 1, limit: 5, sortBy: 'createdAt', sortOrder: 'desc' }),
  });

  const invalidateDashboard = () => {
    queryClient.invalidateQueries({ queryKey: ['dashboard-stats'] });
    queryClient.invalidateQueries({ queryKey: ['jobs-per-day'] });
    queryClient.invalidateQueries({ queryKey: ['most-active-worker'] });
    queryClient.invalidateQueries({ queryKey: ['jobs'] });
  };

  useSocketEvent('job:updated', invalidateDashboard);
  useSocketEvent('job:created', invalidateDashboard);
  useSocketEvent('stats:updated', invalidateDashboard);
  useSocketEvent('worker:updated', () => {
    queryClient.invalidateQueries({ queryKey: ['workers'] });
  });

  const burstMutation = useMutation({
    mutationFn: () => Promise.all(DEMO_BURST.map((item) => jobsApi.create(item))),
    onSuccess: () => {
      setBurstError(null);
      addToast({ variant: 'info', title: 'Demo burst enqueued', description: '5 multi-priority jobs submitted to BullMQ' });
      invalidateDashboard();
    },
    onError: (err: any) => {
      setBurstError(err?.response?.data?.message || 'Failed to enqueue demo burst');
    },
  });

  const seedMutation = useMutation({
    mutationFn: () => analyticsApi.seedDemo(),
    onSuccess: (res) => {
      setBurstError(null);
      addToast({ variant: 'success', title: 'Sample dataset seeded', description: `${res.count} historical & demo jobs added` });
      invalidateDashboard();
    },
    onError: (err: any) => {
      setBurstError(err?.response?.data?.message || 'Failed to seed sample data');
    },
  });

  const series = buildLastNDays(14, perDay ?? []);
  const maxDailyCount = Math.max(1, ...series.map((s) => s.count));
  const onlineCount = workers?.filter((w) => w.status !== 'offline').length ?? 0;

  return (
    <div className="mx-auto max-w-6xl px-6 py-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-semibold">Dashboard</h1>
          <p className="mt-1 text-sm text-muted">
            Realtime overview of your distributed job queue and worker fleet.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            disabled={seedMutation.isPending}
            onClick={() => seedMutation.mutate()}
            className="rounded-lg border border-border bg-surface px-3.5 py-2 text-sm font-medium text-fg transition hover:border-accent/60 hover:bg-surface2 disabled:opacity-50"
          >
            {seedMutation.isPending ? 'Seeding...' : 'Seed Sample Data'}
          </button>
          <button
            disabled={burstMutation.isPending}
            onClick={() => burstMutation.mutate()}
            className="rounded-lg border border-border bg-surface px-3.5 py-2 text-sm font-medium text-fg transition hover:border-accent/60 hover:bg-surface2 disabled:opacity-50"
          >
            {burstMutation.isPending ? 'Enqueuing burst...' : '⚡ Run Demo Burst (5 jobs)'}
          </button>
          <Link
            to="/jobs/new"
            className="rounded-lg bg-accent px-3.5 py-2 text-sm font-medium text-on-accent transition hover:bg-accent/90"
          >
            + New Job
          </Link>
        </div>
      </div>

      {burstError && (
        <div className="mt-4 rounded-xl border border-danger/30 bg-danger/10 px-4 py-2.5 text-sm text-danger">
          {burstError}
        </div>
      )}

      <div className="mt-6">
        {loadingStats ? (
          <StatCardSkeleton count={8} />
        ) : (
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
            <StatCard label="Pending" value={stats?.pending ?? '—'} />
            <StatCard label="Queued" value={stats?.queued ?? '—'} />
            <StatCard label="Running" value={stats?.running ?? '—'} tone="warning" />
            <StatCard label="Completed" value={stats?.completed ?? '—'} accent />
            <StatCard label="Failed" value={stats?.failed ?? '—'} tone={stats?.failed ? 'danger' : 'default'} />
            <StatCard label="Dead Letter" value={stats?.deadLetter ?? '—'} tone={stats?.deadLetter ? 'danger' : 'default'} />
            <StatCard
              label="Success Rate"
              value={stats ? `${stats.successRate}%` : '—'}
              hint={stats ? `${stats.totalJobs} total jobs` : undefined}
              accent
            />
            <StatCard
              label="Avg Processing"
              value={stats ? `${Math.round(stats.avgProcessingTimeMs)}ms` : '—'}
              hint={`${onlineCount} worker${onlineCount === 1 ? '' : 's'} online`}
            />
          </div>
        )}
      </div>

      <div className="mt-8 grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="rounded-xl border border-border bg-surface p-5 lg:col-span-2">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="font-display text-base font-semibold">14-Day Job Throughput</h2>
              <p className="text-xs text-muted">Daily jobs created (UTC)</p>
            </div>
            <span className="font-mono text-xs text-muted">Peak: {Math.max(0, ...series.map((s) => s.count))}/day</span>
          </div>

          <div className="mt-6 flex h-40 items-end gap-2">
            {series.map((day) => {
              const heightPct = day.count > 0 ? Math.max(10, Math.round((day.count / maxDailyCount) * 100)) : 4;
              return (
                <div key={day.date} className="group relative flex h-full flex-1 flex-col items-center justify-end">
                  <div className="pointer-events-none absolute -top-7 hidden whitespace-nowrap rounded border border-border bg-ink px-2 py-0.5 font-mono text-[11px] text-fg shadow group-hover:block">
                    {day.date}: {day.count}
                  </div>
                  <div
                    style={{ height: `${heightPct}%` }}
                    className={`w-full rounded-t transition-all ${
                      day.count > 0 ? 'bg-accent/80 group-hover:bg-accent' : 'bg-surface2'
                    }`}
                  />
                  <span className="mt-2 hidden font-mono text-[10px] text-muted sm:block">
                    {day.label.slice(3)}
                  </span>
                </div>
              );
            })}
          </div>
        </div>

        <div className="flex flex-col justify-between rounded-xl border border-border bg-surface p-5">
          <div>
            <h2 className="font-display text-base font-semibold">Queue Highlights</h2>
            <p className="text-xs text-muted">System health & busiest worker</p>

            <div className="mt-5 space-y-4">
              <div className="rounded-lg border border-border bg-surface2/60 p-3.5">
                <p className="font-mono text-[11px] uppercase text-muted">Most Active Worker</p>
                {topWorker ? (
                  <>
                    <p className="mt-1 truncate font-mono text-sm text-accent">{topWorker._id}</p>
                    <p className="mt-0.5 text-xs text-muted">{topWorker.jobsHandled} jobs handled</p>
                  </>
                ) : (
                  <p className="mt-1 text-sm text-muted">No completed jobs yet</p>
                )}
              </div>

              <div className="rounded-lg border border-border bg-surface2/60 p-3.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-mono uppercase text-muted">Completion Rate</span>
                  <span className="font-mono text-fg">{stats ? `${stats.successRate}%` : '—'}</span>
                </div>
                <div className="mt-2 h-2 overflow-hidden rounded-full bg-ink">
                  <div
                    className="h-full rounded-full bg-accent transition-all duration-500"
                    style={{ width: `${stats?.successRate ?? 0}%` }}
                  />
                </div>
              </div>
            </div>
          </div>

          <Link to="/analytics" className="mt-4 inline-block text-xs font-mono text-accent hover:underline">
            Open full analytics →
          </Link>
        </div>
      </div>

      <div className="mt-8 grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div>
          <div className="flex items-center justify-between">
            <h2 className="font-display text-lg font-semibold">Workers Online</h2>
            <Link to="/workers" className="font-mono text-xs text-accent hover:underline">
              {workers?.length ?? 0} registered →
            </Link>
          </div>
          <div className="mt-4 space-y-3">
            {workers?.length ? (
              workers.map((w) => (
                <div
                  key={w._id}
                  className="flex items-center justify-between rounded-xl border border-border bg-surface p-4"
                >
                  <div className="min-w-0 pr-3">
                    <p className="truncate font-mono text-sm">{w.workerId}</p>
                    <p className="mt-1 text-xs text-muted">
                      {w.jobsProcessed} processed · {w.jobsFailed} failed · seen {formatRelativeTime(w.lastHeartbeatAt)}
                    </p>
                    {w.currentJobId && (
                      <p className="mt-1 truncate font-mono text-[11px] text-accent2">
                        Processing job {w.currentJobId}
                      </p>
                    )}
                  </div>
                  <Badge value={w.status} />
                </div>
              ))
            ) : (
              <div className="rounded-xl border border-dashed border-border bg-surface/50 p-6 text-sm text-muted">
                No workers reporting yet. Start the worker service to begin processing.
              </div>
            )}
          </div>
        </div>

        <div>
          <div className="flex items-center justify-between">
            <h2 className="font-display text-lg font-semibold">Recent Jobs</h2>
            <Link to="/jobs" className="text-xs font-mono text-accent hover:underline">
              View all →
            </Link>
          </div>
          <div className="mt-4 space-y-2.5">
            {recentJobs?.items.length ? (
              recentJobs.items.map((job) => (
                <Link
                  key={job._id}
                  to={`/jobs/${job._id}`}
                  className="flex items-center justify-between rounded-xl border border-border bg-surface p-3.5 transition hover:border-accent/40 hover:bg-surface2"
                >
                  <div className="min-w-0 pr-3">
                    <p className="truncate font-mono text-sm text-fg">{job.name || job.type}</p>
                    <p className="mt-0.5 text-xs text-muted">
                      Attempt {job.attemptsMade}/{job.maxAttempts}
                      {job.processingTimeMs != null ? ` · ${job.processingTimeMs}ms` : ''} · {formatRelativeTime(job.createdAt)}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <Badge value={job.priority} />
                    <Badge value={job.status} />
                  </div>
                </Link>
              ))
            ) : (
              <div className="rounded-xl border border-dashed border-border bg-surface/50 p-6 text-sm text-muted">
                No jobs yet. Click <span className="text-fg">Run Demo Burst</span> or{' '}
                <Link to="/jobs/new" className="text-accent hover:underline">create a job</Link>.
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
