import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import clsx from 'clsx';
import { analyticsApi } from '../api/analytics';
import { StatCard } from '../components/StatCard';
import { StatCardSkeleton } from '../components/Skeleton';
import { AnalyticsRangeKey } from '../types';

const PRESET_RANGES: Array<{ key: AnalyticsRangeKey; label: string }> = [
  { key: 'today', label: 'Today' },
  { key: '7d', label: 'Last 7 Days' },
  { key: '30d', label: 'Last 30 Days' },
  { key: 'custom', label: 'Custom Range' },
];

export default function Analytics() {
  const [range, setRange] = useState<AnalyticsRangeKey>('7d');
  const [fromDate, setFromDate] = useState(() => new Date(Date.now() - 7 * 86_400_000).toISOString().slice(0, 10));
  const [toDate, setToDate] = useState(() => new Date().toISOString().slice(0, 10));

  const queryParams =
    range === 'custom' ? { range, from: fromDate, to: toDate } : { range };
  const enabled = range !== 'custom' || Boolean(fromDate && toDate && fromDate <= toDate);

  const { data: overview, isLoading: loadingOverview, isError: errorOverview } = useQuery({
    queryKey: ['analytics-overview', queryParams],
    queryFn: () => analyticsApi.overview(queryParams),
    enabled,
  });

  const { data: timeseries } = useQuery({
    queryKey: ['analytics-timeseries', queryParams],
    queryFn: () => analyticsApi.timeseries(queryParams),
    enabled,
  });

  const { data: workerPerf } = useQuery({
    queryKey: ['analytics-workers', queryParams],
    queryFn: () => analyticsApi.workers(queryParams),
    enabled,
  });

  const points = timeseries?.points ?? [];
  const maxBar = Math.max(1, ...points.map((p) => p.completed + p.failed));
  const maxLatency = Math.max(1, ...points.map((p) => p.avgProcessingTimeMs));

  const priorityEntries = overview
    ? [
        { label: 'Critical', count: overview.priorityDistribution.critical, color: 'bg-red-400' },
        { label: 'High', count: overview.priorityDistribution.high, color: 'bg-danger' },
        { label: 'Normal', count: overview.priorityDistribution.normal, color: 'bg-accent2' },
        { label: 'Low', count: overview.priorityDistribution.low, color: 'bg-muted' },
      ]
    : [];
  const totalPriority = Math.max(1, priorityEntries.reduce((s, p) => s + p.count, 0));

  return (
    <div className="mx-auto max-w-6xl px-6 py-10">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-semibold">Analytics & Reports</h1>
          <p className="mt-1 text-sm text-muted">
            Throughput, latency trends, priority breakdown, and worker execution metrics.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {PRESET_RANGES.map((item) => (
            <button
              key={item.key}
              onClick={() => setRange(item.key)}
              className={clsx(
                'rounded-lg border px-3 py-1.5 text-xs font-medium transition',
                range === item.key
                  ? 'border-accent bg-accent/15 text-accent'
                  : 'border-border bg-surface text-muted hover:text-fg'
              )}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      {range === 'custom' && (
        <div className="mt-4 flex flex-wrap items-center gap-3 rounded-xl border border-border bg-surface p-3 text-xs">
          <label className="text-muted">From</label>
          <input
            type="date"
            value={fromDate}
            onChange={(e) => setFromDate(e.target.value)}
            className="rounded border border-border bg-surface2 px-2.5 py-1.5 text-fg"
          />
          <label className="text-muted">To</label>
          <input
            type="date"
            value={toDate}
            onChange={(e) => setToDate(e.target.value)}
            className="rounded border border-border bg-surface2 px-2.5 py-1.5 text-fg"
          />
          {fromDate > toDate && <span className="text-danger">"From" must be before "To"</span>}
        </div>
      )}

      {errorOverview && (
        <div className="mt-6 rounded-xl border border-danger/30 bg-danger/10 p-4 text-sm text-danger">
          Failed to load analytics data.
        </div>
      )}

      <div className="mt-6">
        {loadingOverview ? (
          <StatCardSkeleton count={4} />
        ) : (
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
            <StatCard label="Total Jobs" value={overview?.totalJobs ?? 0} />
            <StatCard
              label="Success Rate"
              value={overview ? `${overview.successRate}%` : '—'}
              hint={overview ? `${overview.completed} ok · ${overview.failed + overview.deadLetter} failed` : undefined}
              accent
            />
            <StatCard
              label="Avg Processing"
              value={overview ? `${overview.avgProcessingTimeMs}ms` : '—'}
              hint={overview ? `min ${overview.minProcessingTimeMs}ms · max ${overview.maxProcessingTimeMs}ms` : undefined}
            />
            <StatCard
              label="Throughput"
              value={overview ? `${overview.throughputPerHour}/hr` : '—'}
              hint={timeseries ? `${timeseries.granularity}ly buckets` : undefined}
            />
          </div>
        )}
      </div>

      <div className="mt-8 grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="rounded-2xl border border-border bg-surface p-5 lg:col-span-2">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="font-display text-base font-semibold">Successful vs Failed Jobs</h2>
              <p className="text-xs text-muted">Processed outcomes over selected timeframe</p>
            </div>
            <div className="flex items-center gap-4 text-xs">
              <span className="flex items-center gap-1.5 text-accent">
                <span className="h-2.5 w-2.5 rounded-sm bg-accent" /> Completed
              </span>
              <span className="flex items-center gap-1.5 text-danger">
                <span className="h-2.5 w-2.5 rounded-sm bg-danger" /> Failed / DLQ
              </span>
            </div>
          </div>

          {points.length === 0 ? (
            <div className="mt-8 flex h-44 items-center justify-center text-sm text-muted">
              No job activity in this timeframe.
            </div>
          ) : (
            <div className="mt-6 flex h-48 items-end gap-2">
              {points.map((pt) => {
                const okH = Math.round((pt.completed / maxBar) * 100);
                const failH = Math.round((pt.failed / maxBar) * 100);
                return (
                  <div key={pt.bucket} className="group relative flex h-full flex-1 flex-col items-center justify-end">
                    <div className="pointer-events-none absolute -top-8 z-10 hidden whitespace-nowrap rounded border border-border bg-ink px-2 py-0.5 font-mono text-[11px] text-fg shadow group-hover:block">
                      {pt.bucket}: {pt.completed} ok, {pt.failed} fail
                    </div>
                    <div className="flex w-full max-w-[28px] flex-col justify-end overflow-hidden rounded-t h-full">
                      {pt.failed > 0 && (
                        <div style={{ height: `${Math.max(4, failH)}%` }} className="w-full bg-danger/85" />
                      )}
                      {pt.completed > 0 && (
                        <div style={{ height: `${Math.max(4, okH)}%` }} className="w-full bg-accent/85" />
                      )}
                      {pt.completed === 0 && pt.failed === 0 && (
                        <div style={{ height: '4%' }} className="w-full bg-surface2" />
                      )}
                    </div>
                    <span className="mt-2 truncate font-mono text-[10px] text-muted max-w-full">
                      {timeseries?.granularity === 'hour' ? pt.bucket.slice(11, 16) : pt.bucket.slice(5)}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="rounded-2xl border border-border bg-surface p-5">
          <h2 className="font-display text-base font-semibold">Priority Distribution</h2>
          <p className="text-xs text-muted">Volume split across queue priority tiers</p>

          <div className="mt-6 space-y-4">
            {priorityEntries.map((entry) => {
              const pct = overview && overview.totalJobs > 0 ? Math.round((entry.count / totalPriority) * 100) : 0;
              return (
                <div key={entry.label}>
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-mono uppercase text-fg">{entry.label}</span>
                    <span className="font-mono text-muted">
                      {entry.count} ({pct}%)
                    </span>
                  </div>
                  <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-surface2">
                    <div className={clsx('h-full rounded-full transition-all', entry.color)} style={{ width: `${pct}%` }} />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      <div className="mt-6 rounded-2xl border border-border bg-surface p-5">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="font-display text-base font-semibold">Average Processing Time Trend</h2>
            <p className="text-xs text-muted">Mean execution duration (ms) across completed jobs</p>
          </div>
          <span className="font-mono text-xs text-muted">Peak: {maxLatency}ms</span>
        </div>

        {points.length === 0 ? (
          <div className="mt-6 flex h-36 items-center justify-center text-sm text-muted">
            No latency metrics recorded in this timeframe.
          </div>
        ) : (
          <div className="mt-4">
            <svg viewBox="0 0 600 140" className="h-36 w-full overflow-visible">
              <defs>
                <linearGradient id="latencyGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#5EEAD4" stopOpacity="0.35" />
                  <stop offset="100%" stopColor="#5EEAD4" stopOpacity="0" />
                </linearGradient>
              </defs>
              {(() => {
                const stepX = points.length > 1 ? 580 / (points.length - 1) : 0;
                const coords = points.map((p, idx) => {
                  const x = points.length > 1 ? 10 + idx * stepX : 300;
                  const y = 125 - (p.avgProcessingTimeMs / maxLatency) * 105;
                  return { x, y, ...p };
                });
                const linePath = coords.map((c, idx) => `${idx === 0 ? 'M' : 'L'} ${c.x} ${c.y}`).join(' ');
                const areaPath =
                  coords.length > 1
                    ? `${linePath} L ${coords[coords.length - 1].x} 130 L ${coords[0].x} 130 Z`
                    : '';

                return (
                  <>
                    {areaPath && <path d={areaPath} fill="url(#latencyGrad)" />}
                    {coords.length > 1 && (
                      <path d={linePath} fill="none" stroke="#5EEAD4" strokeWidth="2.5" strokeLinecap="round" />
                    )}
                    {coords.map((c) => (
                      <g key={c.bucket}>
                        <circle cx={c.x} cy={c.y} r="4" fill="#5EEAD4" />
                        <title>{`${c.bucket}: ${c.avgProcessingTimeMs}ms (${c.total} jobs)`}</title>
                      </g>
                    ))}
                  </>
                );
              })()}
            </svg>
          </div>
        )}
      </div>

      <div className="mt-6 overflow-hidden rounded-2xl border border-border bg-surface">
        <div className="border-b border-border px-5 py-4">
          <h2 className="font-display text-base font-semibold">Worker Performance</h2>
          <p className="text-xs text-muted">Throughput, reliability, and latency by worker node</p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-surface2 text-left text-xs uppercase tracking-wide text-muted">
              <tr>
                <th className="px-5 py-3">Worker ID</th>
                <th className="px-5 py-3">Jobs Handled</th>
                <th className="px-5 py-3">Completed</th>
                <th className="px-5 py-3">Failed / DLQ</th>
                <th className="px-5 py-3">Success Rate</th>
                <th className="px-5 py-3">Avg Duration</th>
              </tr>
            </thead>
            <tbody>
              {(!workerPerf || workerPerf.length === 0) && (
                <tr>
                  <td colSpan={6} className="px-5 py-6 text-center text-muted">
                    No worker execution history in this timeframe.
                  </td>
                </tr>
              )}
              {workerPerf?.map((row) => (
                <tr key={row.workerId} className="border-t border-border hover:bg-surface2/60">
                  <td className="px-5 py-3 font-mono text-xs text-accent">{row.workerId}</td>
                  <td className="px-5 py-3 font-mono">{row.jobsHandled}</td>
                  <td className="px-5 py-3 font-mono text-accent">{row.completed}</td>
                  <td className="px-5 py-3 font-mono text-danger">{row.failed}</td>
                  <td className="px-5 py-3 font-mono">{row.successRate}%</td>
                  <td className="px-5 py-3 font-mono text-muted">{row.avgProcessingTimeMs}ms</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
