import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { jobsApi } from '../api/jobs';
import { Badge } from '../components/Badge';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { useSocketEvent } from '../hooks/useSocket';
import { Job, JobPriority } from '../types';

function formatCountdown(runAt?: string, nowMs = Date.now()): string {
  if (!runAt) return '—';
  const diffSec = Math.floor((new Date(runAt).getTime() - nowMs) / 1000);
  if (diffSec <= 0) return 'Due now';
  if (diffSec < 60) return `in ${diffSec}s`;
  if (diffSec < 3600) return `in ${Math.floor(diffSec / 60)}m ${diffSec % 60}s`;
  const hours = Math.floor(diffSec / 3600);
  const mins = Math.floor((diffSec % 3600) / 60);
  return `in ${hours}h ${mins}m`;
}

function toLocalDatetimeValue(iso?: string): string {
  const date = iso ? new Date(iso) : new Date(Date.now() + 60_000);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export default function ScheduledJobs() {
  const queryClient = useQueryClient();
  const [page, setPage] = useState(1);
  const [nowMs, setNowMs] = useState(Date.now());
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [editingJob, setEditingJob] = useState<Job | null>(null);
  const [editName, setEditName] = useState('');
  const [editPriority, setEditPriority] = useState<JobPriority>('normal');
  const [editRunAt, setEditRunAt] = useState('');
  const [editPayload, setEditPayload] = useState('{}');
  const [cancelTarget, setCancelTarget] = useState<Job | null>(null);

  useEffect(() => {
    const timer = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  const { data, isLoading, isError } = useQuery({
    queryKey: ['scheduled-jobs', page],
    queryFn: () => jobsApi.listScheduled({ page, limit: 15 }),
  });

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ['scheduled-jobs'] });
    queryClient.invalidateQueries({ queryKey: ['jobs'] });
    queryClient.invalidateQueries({ queryKey: ['dashboard-stats'] });
  };

  useSocketEvent('job:created', invalidate);
  useSocketEvent('job:updated', invalidate);

  const updateMutation = useMutation({
    mutationFn: ({ id, payload }: { id: string; payload: Parameters<typeof jobsApi.update>[1] }) =>
      jobsApi.update(id, payload),
    onSuccess: () => {
      setErrorMsg(null);
      setEditingJob(null);
      invalidate();
    },
    onError: (err: any) => {
      setErrorMsg(err?.response?.data?.message || 'Failed to update scheduled job');
    },
  });

  const cancelMutation = useMutation({
    mutationFn: (id: string) => jobsApi.cancel(id),
    onSuccess: () => {
      setErrorMsg(null);
      setCancelTarget(null);
      invalidate();
    },
    onError: (err: any) => {
      setErrorMsg(err?.response?.data?.message || 'Failed to cancel scheduled job');
      setCancelTarget(null);
    },
  });

  const openEdit = (job: Job) => {
    setErrorMsg(null);
    setEditingJob(job);
    setEditName(job.name || job.type);
    setEditPriority(job.priority === 'medium' ? 'normal' : job.priority);
    setEditRunAt(toLocalDatetimeValue(job.runAt));
    setEditPayload(JSON.stringify(job.payload, null, 2));
  };

  const handleSaveEdit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingJob) return;
    let parsed: Record<string, unknown>;
    try {
      const raw = JSON.parse(editPayload);
      if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
        setErrorMsg('Payload must be a JSON object');
        return;
      }
      parsed = raw;
    } catch {
      setErrorMsg('Payload must be valid JSON');
      return;
    }
    const isoRunAt = new Date(editRunAt).toISOString();
    updateMutation.mutate({
      id: editingJob._id,
      payload: {
        name: editName.trim() || undefined,
        priority: editPriority,
        runAt: isoRunAt,
        payload: parsed,
      },
    });
  };

  return (
    <div className="mx-auto max-w-6xl px-6 py-10">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-semibold">Scheduled Jobs</h1>
          <p className="mt-1 text-sm text-muted">
            Upcoming delayed jobs waiting for their scheduled execution timestamp.
          </p>
        </div>
        <Link
          to="/jobs/new"
          className="rounded-lg bg-accent px-3.5 py-2 text-sm font-medium text-on-accent hover:bg-accent/90"
        >
          + Schedule Job
        </Link>
      </div>

      {errorMsg && (
        <div className="mt-4 rounded-xl border border-danger/30 bg-danger/10 px-4 py-2.5 text-sm text-danger">
          {errorMsg}
        </div>
      )}

      <div className="mt-6 overflow-x-auto rounded-xl border border-border">
        <table className="w-full text-sm">
          <thead className="bg-surface2 text-left text-xs uppercase tracking-wide text-muted">
            <tr>
              <th className="px-4 py-3">Job</th>
              <th className="px-4 py-3">Priority</th>
              <th className="px-4 py-3">Next Execution</th>
              <th className="px-4 py-3">Countdown</th>
              <th className="px-4 py-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody>
            {isLoading && (
              <tr><td colSpan={5} className="px-4 py-6 text-center text-muted">Loading scheduled jobs...</td></tr>
            )}
            {isError && (
              <tr><td colSpan={5} className="px-4 py-6 text-center text-danger">Failed to load scheduled jobs.</td></tr>
            )}
            {!isLoading && !isError && data?.items.length === 0 && (
              <tr>
                <td colSpan={5} className="px-4 py-8 text-center text-muted">
                  No upcoming scheduled jobs. Create one with a future date or delay.
                </td>
              </tr>
            )}
            {data?.items.map((job) => (
              <tr key={job._id} className="border-t border-border bg-surface hover:bg-surface2/70">
                <td className="px-4 py-3">
                  <Link to={`/jobs/${job._id}`} className="font-medium text-accent hover:underline">
                    {job.name || job.type}
                  </Link>
                  <p className="mt-0.5 font-mono text-xs text-muted">{job.type} · {job._id.slice(-8)}</p>
                </td>
                <td className="px-4 py-3"><Badge value={job.priority} /></td>
                <td className="px-4 py-3 text-muted">
                  {job.runAt ? new Date(job.runAt).toLocaleString() : '—'}
                </td>
                <td className="px-4 py-3 font-mono text-xs text-indigo-300">
                  {formatCountdown(job.runAt, nowMs)}
                </td>
                <td className="px-4 py-3 text-right">
                  <div className="inline-flex gap-2">
                    <button
                      onClick={() => openEdit(job)}
                      className="rounded border border-border px-2.5 py-1 text-xs text-fg hover:border-accent"
                    >
                      Edit / Reschedule
                    </button>
                    <button
                      onClick={() => setCancelTarget(job)}
                      className="rounded border border-danger/40 px-2.5 py-1 text-xs text-danger hover:bg-danger/10"
                    >
                      Cancel
                    </button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {data && data.totalPages > 1 && (
        <div className="mt-4 flex items-center justify-center gap-3 text-sm">
          <button disabled={page <= 1} onClick={() => setPage((p) => p - 1)} className="rounded-lg border border-border px-3 py-1.5 disabled:opacity-40">
            Prev
          </button>
          <span className="text-muted">Page {data.page} of {data.totalPages}</span>
          <button disabled={page >= data.totalPages} onClick={() => setPage((p) => p + 1)} className="rounded-lg border border-border px-3 py-1.5 disabled:opacity-40">
            Next
          </button>
        </div>
      )}

      {editingJob && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 px-4 backdrop-blur-sm">
          <form onSubmit={handleSaveEdit} className="w-full max-w-lg rounded-2xl border border-border bg-surface p-6">
            <h3 className="font-display text-lg font-semibold">Edit Scheduled Job</h3>
            <p className="mt-1 font-mono text-xs text-muted">{editingJob._id}</p>

            <div className="mt-4 space-y-4">
              <div>
                <label className="mb-1 block text-xs font-mono uppercase text-muted">Job Name</label>
                <input
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  className="w-full rounded-lg border border-border bg-surface2 px-3 py-2 text-sm outline-none focus:border-accent"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-mono uppercase text-muted">Priority</label>
                  <select
                    value={editPriority}
                    onChange={(e) => setEditPriority(e.target.value as JobPriority)}
                    className="w-full rounded-lg border border-border bg-surface2 px-3 py-2 text-sm"
                  >
                    <option value="critical">Critical</option>
                    <option value="high">High</option>
                    <option value="normal">Normal</option>
                    <option value="low">Low</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-mono uppercase text-muted">Run At</label>
                  <input
                    type="datetime-local"
                    value={editRunAt}
                    onChange={(e) => setEditRunAt(e.target.value)}
                    required
                    className="w-full rounded-lg border border-border bg-surface2 px-3 py-2 text-sm"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-mono uppercase text-muted">Payload (JSON)</label>
                <textarea
                  rows={5}
                  value={editPayload}
                  onChange={(e) => setEditPayload(e.target.value)}
                  className="w-full rounded-lg border border-border bg-surface2 px-3 py-2 font-mono text-xs outline-none focus:border-accent"
                />
              </div>
            </div>

            <div className="mt-6 flex justify-end gap-3">
              <button
                type="button"
                onClick={() => setEditingJob(null)}
                className="rounded-lg border border-border px-4 py-2 text-sm text-muted hover:text-fg"
              >
                Close
              </button>
              <button
                type="submit"
                disabled={updateMutation.isPending}
                className="rounded-lg bg-accent px-4 py-2 text-sm font-medium text-on-accent hover:bg-accent/90 disabled:opacity-50"
              >
                {updateMutation.isPending ? 'Saving...' : 'Save Schedule'}
              </button>
            </div>
          </form>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(cancelTarget)}
        title="Cancel Scheduled Job?"
        description={`Cancel "${cancelTarget?.name || cancelTarget?.type}" scheduled for ${
          cancelTarget?.runAt ? new Date(cancelTarget.runAt).toLocaleString() : 'future execution'
        }? It will be removed from the queue.`}
        confirmLabel="Cancel Job"
        destructive
        busy={cancelMutation.isPending}
        onCancel={() => setCancelTarget(null)}
        onConfirm={() => cancelTarget && cancelMutation.mutate(cancelTarget._id)}
      />
    </div>
  );
}
