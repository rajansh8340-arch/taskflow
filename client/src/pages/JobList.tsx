import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { jobsApi } from '../api/jobs';
import { Badge } from '../components/Badge';
import { TableSkeleton } from '../components/Skeleton';
import { useSocketEvent } from '../hooks/useSocket';

const STATUS_OPTIONS = ['', 'pending', 'scheduled', 'queued', 'running', 'completed', 'failed', 'dead_letter', 'cancelled'];
const PRIORITY_OPTIONS = ['', 'critical', 'high', 'normal', 'low'];
const SORT_OPTIONS = [
  { label: 'Newest first', sortBy: 'createdAt', sortOrder: 'desc' as const },
  { label: 'Oldest first', sortBy: 'createdAt', sortOrder: 'asc' as const },
  { label: 'Slowest execution', sortBy: 'processingTimeMs', sortOrder: 'desc' as const },
  { label: 'Fastest execution', sortBy: 'processingTimeMs', sortOrder: 'asc' as const },
  { label: 'Most attempts', sortBy: 'attemptsMade', sortOrder: 'desc' as const },
];

export default function JobList() {
  const queryClient = useQueryClient();
  const [status, setStatus] = useState('');
  const [priority, setPriority] = useState('');
  const [search, setSearch] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [sortIdx, setSortIdx] = useState(0);
  const [page, setPage] = useState(1);
  const [actionError, setActionError] = useState<string | null>(null);

  const activeSort = SORT_OPTIONS[sortIdx];

  const { data, isLoading, isError } = useQuery({
    queryKey: ['jobs', { status, priority, search, fromDate, toDate, page, sortIdx }],
    queryFn: () =>
      jobsApi.list({
        status: status || undefined,
        priority: priority || undefined,
        search: search || undefined,
        from: fromDate || undefined,
        to: toDate || undefined,
        sortBy: activeSort.sortBy,
        sortOrder: activeSort.sortOrder,
        page,
        limit: 10,
      }),
  });

  useSocketEvent('job:updated', () => queryClient.invalidateQueries({ queryKey: ['jobs'] }));
  useSocketEvent('job:created', () => queryClient.invalidateQueries({ queryKey: ['jobs'] }));

  const retryMutation = useMutation({
    mutationFn: (id: string) => jobsApi.retry(id),
    onSuccess: () => {
      setActionError(null);
      queryClient.invalidateQueries({ queryKey: ['jobs'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard-stats'] });
    },
    onError: (err: any) => {
      setActionError(err?.response?.data?.message || 'Failed to retry job');
    },
  });

  const cancelMutation = useMutation({
    mutationFn: (id: string) => jobsApi.cancel(id),
    onSuccess: () => {
      setActionError(null);
      queryClient.invalidateQueries({ queryKey: ['jobs'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard-stats'] });
    },
    onError: (err: any) => {
      setActionError(err?.response?.data?.message || 'Failed to cancel job');
    },
  });

  const hasActiveFilters = Boolean(status || priority || search || fromDate || toDate || sortIdx !== 0);
  const startItem = data && data.total > 0 ? (data.page - 1) * data.limit + 1 : 0;
  const endItem = data ? Math.min(data.page * data.limit, data.total) : 0;

  return (
    <div className="mx-auto max-w-6xl px-6 py-10">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-semibold">Jobs</h1>
          {data && (
            <p className="mt-1 text-xs text-muted">
              {data.total > 0 ? `Showing ${startItem}–${endItem} of ${data.total} jobs` : 'No matching jobs'}
            </p>
          )}
        </div>
        <Link to="/jobs/new" className="rounded-lg bg-accent px-3.5 py-2 text-sm font-medium text-on-accent hover:bg-accent/90">
          + New Job
        </Link>
      </div>

      <div className="mt-6 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-6">
        <input
          placeholder="Search Job ID, name, or type..."
          value={search}
          onChange={(e) => { setSearch(e.target.value); setPage(1); }}
          className="rounded-lg border border-border bg-surface2 px-3 py-2 text-sm outline-none focus:border-accent lg:col-span-2"
        />
        <select
          value={status}
          onChange={(e) => { setStatus(e.target.value); setPage(1); }}
          className="rounded-lg border border-border bg-surface2 px-3 py-2 text-sm"
        >
          {STATUS_OPTIONS.map((s) => <option key={s} value={s}>{s ? s.replace('_', ' ') : 'All statuses'}</option>)}
        </select>
        <select
          value={priority}
          onChange={(e) => { setPriority(e.target.value); setPage(1); }}
          className="rounded-lg border border-border bg-surface2 px-3 py-2 text-sm"
        >
          {PRIORITY_OPTIONS.map((p) => <option key={p} value={p}>{p || 'All priorities'}</option>)}
        </select>
        <select
          value={sortIdx}
          onChange={(e) => { setSortIdx(Number(e.target.value)); setPage(1); }}
          className="rounded-lg border border-border bg-surface2 px-3 py-2 text-sm"
        >
          {SORT_OPTIONS.map((opt, idx) => <option key={opt.label} value={idx}>{opt.label}</option>)}
        </select>
        <div className="flex items-center gap-2">
          <input
            type="date"
            aria-label="From date"
            value={fromDate}
            onChange={(e) => { setFromDate(e.target.value); setPage(1); }}
            className="w-full rounded-lg border border-border bg-surface2 px-2 py-2 text-xs text-muted"
          />
          <input
            type="date"
            aria-label="To date"
            value={toDate}
            onChange={(e) => { setToDate(e.target.value); setPage(1); }}
            className="w-full rounded-lg border border-border bg-surface2 px-2 py-2 text-xs text-muted"
          />
        </div>
      </div>

      {hasActiveFilters && (
        <div className="mt-3 flex justify-end">
          <button
            onClick={() => {
              setStatus('');
              setPriority('');
              setSearch('');
              setFromDate('');
              setToDate('');
              setSortIdx(0);
              setPage(1);
            }}
            className="rounded-lg border border-border px-3 py-1 text-xs font-mono text-muted hover:text-fg"
          >
            Reset Filters
          </button>
        </div>
      )}

      {actionError && (
        <div className="mt-4 rounded-xl border border-danger/30 bg-danger/10 px-4 py-2 text-sm text-danger">
          {actionError}
        </div>
      )}

      <div className="mt-5 overflow-x-auto rounded-xl border border-border">
        <table className="w-full text-sm">
          <thead className="bg-surface2 text-left text-xs uppercase tracking-wide text-muted">
            <tr>
              <th className="px-4 py-3">Job</th>
              <th className="px-4 py-3">Priority</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3">Attempts</th>
              <th className="px-4 py-3">Duration</th>
              <th className="px-4 py-3">Created</th>
              <th className="px-4 py-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody>
            {isLoading && <TableSkeleton rows={6} cols={7} />}
            {isError && (
              <tr><td colSpan={7} className="px-4 py-6 text-center text-danger">Failed to load jobs.</td></tr>
            )}
            {!isLoading && !isError && data?.items.length === 0 && (
              <tr><td colSpan={7} className="px-4 py-6 text-center text-muted">No jobs found.</td></tr>
            )}
            {data?.items.map((job) => {
              const canRetry = ['failed', 'dead_letter'].includes(job.status);
              const canCancel = !['completed', 'cancelled', 'failed', 'dead_letter'].includes(job.status);
              return (
                <tr key={job._id} className="border-t border-border bg-surface hover:bg-surface2/70">
                  <td className="px-4 py-3">
                    <Link to={`/jobs/${job._id}`} className="font-medium text-accent hover:underline">
                      {job.name || job.type}
                    </Link>
                    <p className="mt-0.5 font-mono text-[11px] text-muted">
                      {job.type} · {job._id.slice(-8)}
                    </p>
                  </td>
                  <td className="px-4 py-3"><Badge value={job.priority} /></td>
                  <td className="px-4 py-3"><Badge value={job.status} /></td>
                  <td className="px-4 py-3 text-muted">{job.attemptsMade}/{job.maxAttempts}</td>
                  <td className="px-4 py-3 font-mono text-xs text-muted">
                    {job.processingTimeMs != null ? `${job.processingTimeMs}ms` : '—'}
                  </td>
                  <td className="px-4 py-3 text-muted">{new Date(job.createdAt).toLocaleString()}</td>
                  <td className="px-4 py-3 text-right">
                    <div className="inline-flex items-center gap-2">
                      {canRetry && (
                        <button
                          disabled={retryMutation.isPending}
                          onClick={() => retryMutation.mutate(job._id)}
                          className="rounded border border-accent/40 px-2 py-0.5 text-xs text-accent hover:bg-accent/10 disabled:opacity-50"
                        >
                          Retry
                        </button>
                      )}
                      {canCancel && (
                        <button
                          disabled={cancelMutation.isPending}
                          onClick={() => cancelMutation.mutate(job._id)}
                          className="rounded border border-danger/40 px-2 py-0.5 text-xs text-danger hover:bg-danger/10 disabled:opacity-50"
                        >
                          Cancel
                        </button>
                      )}
                      <Link to={`/jobs/${job._id}`} className="text-xs text-muted hover:text-fg">
                        Inspect
                      </Link>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {data && data.totalPages > 1 && (
        <div className="mt-4 flex items-center justify-center gap-3 text-sm">
          <button
            disabled={page <= 1}
            onClick={() => setPage((p) => p - 1)}
            className="rounded-lg border border-border px-3 py-1.5 disabled:opacity-40"
          >
            Prev
          </button>
          <span className="text-muted">Page {data.page} of {data.totalPages}</span>
          <button
            disabled={page >= data.totalPages}
            onClick={() => setPage((p) => p + 1)}
            className="rounded-lg border border-border px-3 py-1.5 disabled:opacity-40"
          >
            Next
          </button>
        </div>
      )}
    </div>
  );
}
