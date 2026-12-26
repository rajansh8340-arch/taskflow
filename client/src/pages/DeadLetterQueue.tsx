import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { jobsApi } from '../api/jobs';
import { Badge } from '../components/Badge';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { useSocketEvent } from '../hooks/useSocket';

export default function DeadLetterQueue() {
  const queryClient = useQueryClient();
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [confirmBulkOpen, setConfirmBulkOpen] = useState(false);

  const { data, isLoading, isError } = useQuery({
    queryKey: ['dlq-jobs', { search, page }],
    queryFn: () => jobsApi.listDlq({ search: search || undefined, page, limit: 15 }),
  });

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ['dlq-jobs'] });
    queryClient.invalidateQueries({ queryKey: ['jobs'] });
    queryClient.invalidateQueries({ queryKey: ['dashboard-stats'] });
  };

  useSocketEvent('job:failed', invalidate);
  useSocketEvent('job:updated', invalidate);

  const retryOneMutation = useMutation({
    mutationFn: (id: string) => jobsApi.retry(id),
    onSuccess: () => {
      setErrorMsg(null);
      invalidate();
    },
    onError: (err: any) => {
      setErrorMsg(err?.response?.data?.message || 'Failed to requeue job');
    },
  });

  const retryAllMutation = useMutation({
    mutationFn: () => jobsApi.retryAllDlq(),
    onSuccess: () => {
      setErrorMsg(null);
      setConfirmBulkOpen(false);
      invalidate();
    },
    onError: (err: any) => {
      setErrorMsg(err?.response?.data?.message || 'Failed to requeue DLQ jobs');
      setConfirmBulkOpen(false);
    },
  });

  return (
    <div className="mx-auto max-w-6xl px-6 py-10">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-semibold">Dead Letter Queue</h1>
          <p className="mt-1 text-sm text-muted">
            Jobs that exhausted all configured retry attempts and require inspection or manual requeue.
          </p>
        </div>
        <button
          disabled={!data?.total || retryAllMutation.isPending}
          onClick={() => setConfirmBulkOpen(true)}
          className="rounded-lg bg-accent px-4 py-2 text-sm font-medium text-on-accent transition hover:bg-accent/90 disabled:opacity-40"
        >
          Requeue All ({data?.total ?? 0})
        </button>
      </div>

      <div className="mt-6 flex gap-3">
        <input
          placeholder="Search DLQ by Job ID, name, type, or failure reason..."
          value={search}
          onChange={(e) => { setSearch(e.target.value); setPage(1); }}
          className="w-full rounded-lg border border-border bg-surface2 px-3 py-2 text-sm outline-none focus:border-accent"
        />
      </div>

      {errorMsg && (
        <div className="mt-4 rounded-xl border border-danger/30 bg-danger/10 px-4 py-2.5 text-sm text-danger">
          {errorMsg}
        </div>
      )}

      <div className="mt-6 space-y-3">
        {isLoading && (
          <div className="rounded-xl border border-border bg-surface p-6 text-center text-sm text-muted">
            Loading dead-letter queue...
          </div>
        )}
        {isError && (
          <div className="rounded-xl border border-danger/30 bg-danger/10 p-6 text-center text-sm text-danger">
            Failed to load dead-letter jobs.
          </div>
        )}
        {!isLoading && !isError && data?.items.length === 0 && (
          <div className="rounded-xl border border-dashed border-border bg-surface/50 p-8 text-center text-sm text-muted">
            Dead letter queue is empty. No jobs have exhausted their retries.
          </div>
        )}
        {data?.items.map((job) => (
          <div
            key={job._id}
            className="flex flex-col justify-between gap-4 rounded-xl border border-danger/30 bg-surface p-5 sm:flex-row sm:items-center"
          >
            <div className="min-w-0 space-y-1.5">
              <div className="flex flex-wrap items-center gap-2">
                <Link to={`/jobs/${job._id}`} className="font-mono text-sm font-semibold text-fg hover:text-accent">
                  {job.name || job.type}
                </Link>
                <Badge value={job.priority} />
                <Badge value={job.status} />
                <span className="font-mono text-xs text-muted">
                  Attempts: {job.attemptsMade}/{job.maxAttempts}
                </span>
              </div>
              <p className="font-mono text-xs text-muted">
                ID: {job._id} · Type: {job.type} · Last failed:{' '}
                {job.lastFailedAt ? new Date(job.lastFailedAt).toLocaleString() : new Date(job.updatedAt).toLocaleString()}
              </p>
              <p className="rounded-lg border border-danger/20 bg-danger/10 px-3 py-1.5 font-mono text-xs text-danger">
                {job.failReason || 'Unknown failure'}
              </p>
            </div>

            <div className="flex shrink-0 items-center gap-2">
              <Link
                to={`/jobs/${job._id}`}
                className="rounded-lg border border-border px-3 py-1.5 text-xs text-muted hover:text-fg"
              >
                Inspect Details
              </Link>
              <button
                disabled={retryOneMutation.isPending}
                onClick={() => retryOneMutation.mutate(job._id)}
                className="rounded-lg bg-accent px-3 py-1.5 text-xs font-medium text-on-accent hover:bg-accent/90 disabled:opacity-50"
              >
                Requeue
              </button>
            </div>
          </div>
        ))}
      </div>

      {data && data.totalPages > 1 && (
        <div className="mt-6 flex items-center justify-center gap-3 text-sm">
          <button disabled={page <= 1} onClick={() => setPage((p) => p - 1)} className="rounded-lg border border-border px-3 py-1.5 disabled:opacity-40">
            Prev
          </button>
          <span className="text-muted">Page {data.page} of {data.totalPages}</span>
          <button disabled={page >= data.totalPages} onClick={() => setPage((p) => p + 1)} className="rounded-lg border border-border px-3 py-1.5 disabled:opacity-40">
            Next
          </button>
        </div>
      )}

      <ConfirmDialog
        open={confirmBulkOpen}
        title="Requeue All Dead-Letter Jobs?"
        description={`This will reset attempts and re-enqueue all ${data?.total ?? 0} dead-letter jobs back onto BullMQ.`}
        confirmLabel="Requeue All"
        busy={retryAllMutation.isPending}
        onCancel={() => setConfirmBulkOpen(false)}
        onConfirm={() => retryAllMutation.mutate()}
      />
    </div>
  );
}
