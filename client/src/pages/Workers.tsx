import { Link } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import clsx from 'clsx';
import { workersApi } from '../api/analytics';
import { Badge } from '../components/Badge';
import { StatCard } from '../components/StatCard';
import { CardSkeleton, StatCardSkeleton } from '../components/Skeleton';
import { useSocketEvent } from '../hooks/useSocket';

function formatDuration(ms?: number): string {
  if (!ms || ms <= 0) return '—';
  const sec = Math.floor(ms / 1000);
  if (sec < 60) return `${sec}s`;
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min}m ${sec % 60}s`;
  const hr = Math.floor(min / 60);
  return `${hr}h ${min % 60}m`;
}

function formatAge(ms?: number): string {
  if (ms == null) return '—';
  if (ms < 1000) return 'just now';
  return `${Math.floor(ms / 1000)}s ago`;
}

export default function Workers() {
  const queryClient = useQueryClient();

  const { data: workers, isLoading, isError } = useQuery({
    queryKey: ['workers'],
    queryFn: workersApi.list,
    refetchInterval: 5000,
  });

  const refresh = () => queryClient.invalidateQueries({ queryKey: ['workers'] });
  useSocketEvent('worker:updated', refresh);
  useSocketEvent('job:updated', refresh);

  const onlineWorkers = workers?.filter((w) => w.status !== 'offline') ?? [];
  const healthyCount = workers?.filter((w) => w.health === 'healthy').length ?? 0;
  const activeCapacity = onlineWorkers.reduce((sum, w) => sum + (w.concurrency ?? 5), 0);
  const activeLoad = onlineWorkers.reduce((sum, w) => sum + (w.activeJobs ?? 0), 0);
  const totalProcessed = workers?.reduce((sum, w) => sum + w.jobsProcessed, 0) ?? 0;

  return (
    <div className="mx-auto max-w-6xl px-6 py-10">
      <div>
        <h1 className="font-display text-2xl font-semibold">Worker Monitoring</h1>
        <p className="mt-1 text-sm text-muted">
          Live health, capacity utilization, heartbeats, and execution activity across BullMQ workers.
        </p>
      </div>

      <div className="mt-6 grid grid-cols-2 gap-4 sm:grid-cols-4">
        <StatCard label="Online Workers" value={onlineWorkers.length} accent />
        <StatCard label="Healthy Nodes" value={healthyCount} />
        <StatCard label="Active Workload" value={`${activeLoad} / ${activeCapacity}`} tone={activeLoad > 0 ? 'warning' : 'default'} />
        <StatCard label="Total Processed" value={totalProcessed} />
      </div>

      {isLoading && (
        <div className="mt-8 space-y-6">
          <StatCardSkeleton count={4} />
          <CardSkeleton count={2} />
        </div>
      )}
      {isError && (
        <div className="mt-8 rounded-xl border border-danger/30 bg-danger/10 p-8 text-center text-sm text-danger">
          Failed to load worker telemetry.
        </div>
      )}

      {!isLoading && !isError && (!workers || workers.length === 0) && (
        <div className="mt-8 rounded-xl border border-dashed border-border bg-surface/50 p-10 text-center text-sm text-muted">
          No workers have reported heartbeats yet. Start the worker process to see live telemetry.
        </div>
      )}

      <div className="mt-8 grid grid-cols-1 gap-5 lg:grid-cols-2">
        {workers?.map((w) => {
          const concurrency = Math.max(1, w.concurrency ?? 5);
          const activeJobs = w.activeJobs ?? (w.status === 'busy' ? 1 : 0);
          const loadPct = Math.min(100, Math.round((activeJobs / concurrency) * 100));
          const healthLabel = w.health ?? (w.status === 'offline' ? 'offline' : 'healthy');

          return (
            <div key={w._id} className="rounded-2xl border border-border bg-surface p-5">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="truncate font-mono text-sm font-semibold text-fg">{w.workerId}</p>
                  <p className="mt-0.5 font-mono text-xs text-muted">
                    {w.host ? `host: ${w.host}` : 'host: unknown'}
                    {w.pid ? ` · pid: ${w.pid}` : ''}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <Badge value={healthLabel} />
                  <Badge value={w.status} />
                </div>
              </div>

              <div className="mt-4">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-mono uppercase text-muted">Workload</span>
                  <span className="font-mono text-fg">
                    {activeJobs} / {concurrency} slots ({loadPct}%)
                  </span>
                </div>
                <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-surface2">
                  <div
                    className={clsx(
                      'h-full rounded-full transition-all',
                      loadPct > 80 ? 'bg-accent2' : 'bg-accent'
                    )}
                    style={{ width: `${loadPct}%` }}
                  />
                </div>
              </div>

              <div className="mt-4 grid grid-cols-4 gap-3 text-center">
                <Metric label="Processed" value={w.jobsProcessed} />
                <Metric label="Failed" value={w.jobsFailed} />
                <Metric label="Uptime" value={formatDuration(w.uptimeMs)} />
                <Metric label="Heartbeat" value={formatAge(w.heartbeatAgeMs)} />
              </div>

              {w.currentJobId && (
                <div className="mt-4 rounded-lg border border-accent2/30 bg-accent2/10 px-3 py-2 text-xs">
                  <span className="font-mono text-accent2">Active Job: </span>
                  <Link to={`/jobs/${w.currentJobId}`} className="font-mono text-fg underline">
                    {w.currentJobId}
                  </Link>
                </div>
              )}

              <div className="mt-4 border-t border-border pt-3">
                <p className="font-mono text-[11px] uppercase text-muted">Recent Processing Activity</p>
                {w.recentJobs && w.recentJobs.length > 0 ? (
                  <div className="mt-2 space-y-1.5">
                    {w.recentJobs.map((rj) => (
                      <Link
                        key={rj._id}
                        to={`/jobs/${rj._id}`}
                        className="flex items-center justify-between rounded-lg bg-surface2/60 px-2.5 py-1.5 text-xs hover:bg-surface2"
                      >
                        <span className="truncate font-mono text-fg">{rj.name || rj.type}</span>
                        <div className="flex items-center gap-2">
                          {rj.processingTimeMs != null && (
                            <span className="font-mono text-[11px] text-muted">{rj.processingTimeMs}ms</span>
                          )}
                          <Badge value={rj.status} />
                        </div>
                      </Link>
                    ))}
                  </div>
                ) : (
                  <p className="mt-1.5 text-xs text-muted">No recent job activity recorded.</p>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function Metric({ label, value }: { label: string; value: string | number }) {
  return (
    <div className="rounded-lg border border-border bg-surface2/50 p-2">
      <p className="font-mono text-[10px] uppercase text-muted">{label}</p>
      <p className="mt-0.5 font-mono text-sm text-fg">{value}</p>
    </div>
  );
}
