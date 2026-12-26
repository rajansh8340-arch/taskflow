import { useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import clsx from 'clsx';
import { jobsApi } from '../api/jobs';
import { Badge } from '../components/Badge';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { useSocketEvent } from '../hooks/useSocket';
import { JobStatus } from '../types';

function getLifecycleStages(status: JobStatus) {
  const terminalLabel =
    status === 'dead_letter'
      ? 'Dead Letter'
      : status === 'failed'
        ? 'Failed'
        : status === 'cancelled'
          ? 'Cancelled'
          : 'Completed';

  const activeIdx =
    status === 'pending'
      ? 0
      : status === 'queued' || status === 'scheduled'
        ? 1
        : status === 'running'
          ? 2
          : 3;

  return {
    activeIdx,
    isErrorTerminal: status === 'failed' || status === 'dead_letter',
    isCancelled: status === 'cancelled',
    stages: ['Created', status === 'scheduled' ? 'Scheduled' : 'Queued', 'Running', terminalLabel],
  };
}

export default function JobDetail() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [actionError, setActionError] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<'payload' | 'result' | null>(null);
  const [logSearch, setLogSearch] = useState('');
  const [logLevel, setLogLevel] = useState('');
  const [logEvent, setLogEvent] = useState('');
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);

  const { data, isLoading } = useQuery({
    queryKey: ['job', id, { logSearch, logLevel, logEvent }],
    queryFn: () =>
      jobsApi.getOne(id!, {
        logSearch: logSearch || undefined,
        logLevel: logLevel || undefined,
        logEvent: logEvent || undefined,
      }),
    enabled: !!id,
  });

  useSocketEvent('job:updated', (payload: any) => {
    if (payload?._id === id) queryClient.invalidateQueries({ queryKey: ['job', id] });
  });

  const retryMutation = useMutation({
    mutationFn: () => jobsApi.retry(id!),
    onSuccess: () => {
      setActionError(null);
      queryClient.invalidateQueries({ queryKey: ['job', id] });
      queryClient.invalidateQueries({ queryKey: ['jobs'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard-stats'] });
    },
    onError: (err: any) => {
      setActionError(
        !err?.response ? 'Cannot reach API server.' : err?.response?.data?.message || 'Failed to retry job'
      );
    },
  });

  const cancelMutation = useMutation({
    mutationFn: () => jobsApi.cancel(id!),
    onSuccess: () => {
      setActionError(null);
      queryClient.invalidateQueries({ queryKey: ['job', id] });
      queryClient.invalidateQueries({ queryKey: ['jobs'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard-stats'] });
    },
    onError: (err: any) => {
      setActionError(
        !err?.response ? 'Cannot reach API server.' : err?.response?.data?.message || 'Failed to cancel job'
      );
    },
  });

  const deleteMutation = useMutation({
    mutationFn: () => jobsApi.remove(id!),
    onSuccess: () => {
      setConfirmDeleteOpen(false);
      queryClient.invalidateQueries({ queryKey: ['jobs'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard-stats'] });
      navigate('/jobs');
    },
    onError: (err: any) => {
      setConfirmDeleteOpen(false);
      setActionError(
        !err?.response ? 'Cannot reach API server.' : err?.response?.data?.message || 'Failed to delete job'
      );
    },
  });

  const copyJson = async (key: 'payload' | 'result', value: unknown) => {
    try {
      await navigator.clipboard.writeText(JSON.stringify(value, null, 2));
      setCopiedKey(key);
      setTimeout(() => setCopiedKey((curr) => (curr === key ? null : curr)), 1500);
    } catch {
      // Clipboard API unavailable
    }
  };

  if (isLoading) return <div className="p-10 text-center text-muted">Loading...</div>;
  if (!data) return <div className="p-10 text-center text-muted">Job not found.</div>;

  const { job, logs } = data;
  const canCancel = !['completed', 'cancelled', 'failed', 'dead_letter'].includes(job.status);
  const canRetry = ['failed', 'dead_letter'].includes(job.status);
  const canDelete = job.status !== 'running';
  const busy = retryMutation.isPending || cancelMutation.isPending || deleteMutation.isPending;
  const lifecycle = getLifecycleStages(job.status);
  const attemptPct = Math.min(100, Math.round((job.attemptsMade / Math.max(1, job.maxAttempts)) * 100));

  return (
    <div className="mx-auto max-w-4xl px-6 py-10">
      <button onClick={() => navigate(-1)} className="text-sm text-muted hover:text-fg">← Back</button>

      <div className="mt-4 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-semibold">{job.name || job.type}</h1>
          <p className="mt-1 font-mono text-xs text-muted">
            {job.type} · {job._id}
          </p>
        </div>
        <div className="flex gap-2">
          <Badge value={job.priority} />
          <Badge value={job.status} />
        </div>
      </div>

      <div className="mt-6 rounded-xl border border-border bg-surface p-4">
        <div className="grid grid-cols-4 gap-2">
          {lifecycle.stages.map((label, idx) => {
            const reached = idx <= lifecycle.activeIdx;
            const isTerminalErr = idx === 3 && lifecycle.isErrorTerminal;
            const isCancelledTerm = idx === 3 && lifecycle.isCancelled;
            return (
              <div key={label} className="flex flex-col gap-2">
                <div
                  className={clsx(
                    'h-1.5 rounded-full transition-all',
                    !reached && 'bg-surface2',
                    reached && !isTerminalErr && !isCancelledTerm && 'bg-accent',
                    isTerminalErr && 'bg-danger',
                    isCancelledTerm && 'bg-muted'
                  )}
                />
                <span
                  className={clsx(
                    'font-mono text-[11px] uppercase',
                    !reached && 'text-muted/60',
                    reached && !isTerminalErr && 'text-fg',
                    isTerminalErr && 'text-danger'
                  )}
                >
                  {label}
                </span>
              </div>
            );
          })}
        </div>
      </div>

      <div className="mt-4 grid grid-cols-2 gap-4 sm:grid-cols-4">
        <div className="rounded-xl border border-border bg-surface p-3">
          <p className="text-xs font-mono uppercase text-muted">Attempts</p>
          <p className="mt-1 text-sm">{job.attemptsMade}/{job.maxAttempts}</p>
          <div className="mt-2 h-1 overflow-hidden rounded-full bg-surface2">
            <div className="h-full bg-accent2 transition-all" style={{ width: `${attemptPct}%` }} />
          </div>
        </div>
        <Info label="Worker" value={job.workerId || '—'} />
        <Info label="Processing Time" value={job.processingTimeMs != null ? `${job.processingTimeMs}ms` : '—'} />
        <Info label="Created" value={new Date(job.createdAt).toLocaleString()} />
      </div>

      <div className="mt-3 grid grid-cols-2 gap-4 sm:grid-cols-4">
        <Info
          label="Backoff Policy"
          value={`${job.backoffType ?? 'exponential'} (${job.backoffDelayMs ?? 2000}ms)`}
        />
        <Info
          label="Next Run / Scheduled"
          value={job.nextRunAt ? new Date(job.nextRunAt).toLocaleString() : job.runAt ? new Date(job.runAt).toLocaleString() : '—'}
        />
        <Info
          label="Last Failed"
          value={job.lastFailedAt ? new Date(job.lastFailedAt).toLocaleString() : '—'}
        />
        <Info label="Idempotency Key" value={job.idempotencyKey || '—'} />
      </div>

      {job.failReason && (
        <div className="mt-6 rounded-xl border border-danger/30 bg-danger/10 p-4 text-sm text-danger">
          <p className="font-mono text-xs uppercase text-danger/70">Fail reason</p>
          <p className="mt-1">{job.failReason}</p>
        </div>
      )}

      {actionError && <p className="mt-4 text-sm text-danger">{actionError}</p>}

      <div className="mt-6 flex flex-wrap gap-3">
        {canRetry && (
          <button
            disabled={busy}
            onClick={() => retryMutation.mutate()}
            className="rounded-lg bg-accent px-4 py-2 text-sm font-medium text-on-accent hover:bg-accent/90 disabled:opacity-50"
          >
            {retryMutation.isPending ? 'Retrying...' : 'Retry Job'}
          </button>
        )}
        {canCancel && (
          <button
            disabled={busy}
            onClick={() => cancelMutation.mutate()}
            className="rounded-lg border border-danger/40 px-4 py-2 text-sm font-medium text-danger hover:bg-danger/10 disabled:opacity-50"
          >
            {cancelMutation.isPending ? 'Cancelling...' : 'Cancel Job'}
          </button>
        )}
        {canDelete && (
          <button
            disabled={busy}
            onClick={() => setConfirmDeleteOpen(true)}
            className="rounded-lg border border-border px-4 py-2 text-sm font-medium text-muted hover:text-fg disabled:opacity-50"
          >
            {deleteMutation.isPending ? 'Deleting...' : 'Delete Job'}
          </button>
        )}
      </div>

      <div className="mt-10">
        <div className="flex items-center justify-between">
          <h2 className="font-display text-lg font-semibold">Payload</h2>
          <button
            type="button"
            onClick={() => copyJson('payload', job.payload)}
            className="rounded border border-border px-2.5 py-1 font-mono text-xs text-muted hover:text-fg"
          >
            {copiedKey === 'payload' ? 'Copied!' : 'Copy JSON'}
          </button>
        </div>
        <pre className="mt-3 overflow-x-auto rounded-xl border border-border bg-surface p-4 font-mono text-xs">
{JSON.stringify(job.payload, null, 2)}
        </pre>
      </div>

      {job.result != null && (
        <div className="mt-6">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-lg font-semibold">Result</h2>
            <button
              type="button"
              onClick={() => copyJson('result', job.result)}
              className="rounded border border-border px-2.5 py-1 font-mono text-xs text-muted hover:text-fg"
            >
              {copiedKey === 'result' ? 'Copied!' : 'Copy JSON'}
            </button>
          </div>
          <pre className="mt-3 overflow-x-auto rounded-xl border border-border bg-surface p-4 font-mono text-xs">
{JSON.stringify(job.result, null, 2)}
          </pre>
        </div>
      )}

      <div className="mt-10">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-display text-lg font-semibold">Execution & Retry Logs ({logs.length})</h2>
          <div className="flex flex-wrap gap-2">
            <input
              value={logSearch}
              onChange={(e) => setLogSearch(e.target.value)}
              placeholder="Search logs..."
              className="rounded-lg border border-border bg-surface2 px-2.5 py-1 text-xs outline-none focus:border-accent"
            />
            <select
              value={logLevel}
              onChange={(e) => setLogLevel(e.target.value)}
              className="rounded-lg border border-border bg-surface2 px-2.5 py-1 text-xs"
            >
              <option value="">All levels</option>
              <option value="info">info</option>
              <option value="warn">warn</option>
              <option value="error">error</option>
            </select>
            <select
              value={logEvent}
              onChange={(e) => setLogEvent(e.target.value)}
              className="rounded-lg border border-border bg-surface2 px-2.5 py-1 text-xs"
            >
              <option value="">All events</option>
              <option value="created">created</option>
              <option value="scheduled">scheduled</option>
              <option value="rescheduled">rescheduled</option>
              <option value="queued">queued</option>
              <option value="started">started</option>
              <option value="retry">retry</option>
              <option value="completed">completed</option>
              <option value="failed">failed</option>
              <option value="cancelled">cancelled</option>
              <option value="recovered">recovered</option>
            </select>
          </div>
        </div>

        <ol className="mt-4 space-y-2.5 border-l border-border pl-4">
          {logs.length === 0 ? (
            <li className="text-sm text-muted">No logs match the current filter.</li>
          ) : (
            logs.map((log) => (
              <li key={log._id} className="rounded-lg border border-border/60 bg-surface p-3 text-sm">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-xs text-muted">
                    {new Date(log.createdAt).toLocaleString()}
                  </span>
                  <Badge value={log.event} />
                  {log.level && (
                    <span
                      className={clsx(
                        'rounded px-1.5 py-0.5 font-mono text-[10px] uppercase',
                        log.level === 'error' && 'bg-danger/20 text-danger',
                        log.level === 'warn' && 'bg-accent2/20 text-accent2',
                        log.level === 'info' && 'bg-surface2 text-muted'
                      )}
                    >
                      {log.level}
                    </span>
                  )}
                  {log.attempt != null && (
                    <span className="font-mono text-xs text-muted">attempt #{log.attempt}</span>
                  )}
                  {log.durationMs != null && (
                    <span className="font-mono text-xs text-accent">{log.durationMs}ms</span>
                  )}
                  {log.workerId && (
                    <span className="font-mono text-xs text-muted">worker: {log.workerId}</span>
                  )}
                </div>
                {log.message && <p className="mt-1.5 text-sm text-fg/90">{log.message}</p>}
              </li>
            ))
          )}
        </ol>
      </div>

      <ConfirmDialog
        open={confirmDeleteOpen}
        title="Delete Job?"
        description="This permanently removes the job record and all of its execution logs."
        confirmLabel="Delete Job"
        destructive
        busy={deleteMutation.isPending}
        onCancel={() => setConfirmDeleteOpen(false)}
        onConfirm={() => deleteMutation.mutate()}
      />
    </div>
  );
}

function Info({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl border border-border bg-surface p-3">
      <p className="text-xs font-mono uppercase text-muted">{label}</p>
      <p className="mt-1 truncate text-sm">{value}</p>
    </div>
  );
}
