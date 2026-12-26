import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import clsx from 'clsx';
import { jobsApi } from '../api/jobs';
import { BackoffType, JobPriority } from '../types';

interface JobPreset {
  id: string;
  label: string;
  name: string;
  type: string;
  priority: JobPriority;
  delaySeconds: number;
  maxAttempts: number;
  backoffType: BackoffType;
  backoffDelayMs: number;
  payload: Record<string, unknown>;
}

const PRESETS: JobPreset[] = [
  {
    id: 'email',
    label: 'Send Email',
    name: 'User Onboarding Email',
    type: 'send-email',
    priority: 'critical',
    delaySeconds: 0,
    maxAttempts: 3,
    backoffType: 'exponential',
    backoffDelayMs: 2000,
    payload: { to: 'developer@queueflow.dev', subject: 'Welcome to QueueFlow', template: 'onboarding' },
  },
  {
    id: 'report',
    label: 'PDF Report',
    name: 'Monthly Throughput PDF',
    type: 'generate-report',
    priority: 'high',
    delaySeconds: 0,
    maxAttempts: 3,
    backoffType: 'exponential',
    backoffDelayMs: 2000,
    payload: { report: 'monthly-throughput', format: 'pdf', rows: 1850 },
  },
  {
    id: 'webhook',
    label: 'Scheduled Webhook',
    name: 'Delayed Partner Webhook',
    type: 'webhook-dispatch',
    priority: 'normal',
    delaySeconds: 15,
    maxAttempts: 4,
    backoffType: 'fixed',
    backoffDelayMs: 3000,
    payload: { url: 'https://api.example.com/webhooks/jobs', event: 'job.completed' },
  },
  {
    id: 'flaky',
    label: 'Flaky Task (Retry Demo)',
    name: 'Transient Retry Demo',
    type: 'flaky-task',
    priority: 'normal',
    delaySeconds: 0,
    maxAttempts: 5,
    backoffType: 'exponential',
    backoffDelayMs: 2000,
    payload: { simulateTransientFailure: true, example: 'value' },
  },
  {
    id: 'dlq',
    label: 'Dead-Letter Demo',
    name: 'Guaranteed DLQ Failure',
    type: 'flaky-task',
    priority: 'low',
    delaySeconds: 0,
    maxAttempts: 2,
    backoffType: 'fixed',
    backoffDelayMs: 1000,
    payload: { forceFail: true, reason: 'Demonstrate exponential backoff into dead_letter' },
  },
];

function defaultFutureDatetime(): string {
  const d = new Date(Date.now() + 5 * 60_000);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export default function NewJob() {
  const navigate = useNavigate();
  const [selectedPreset, setSelectedPreset] = useState<string>('flaky');
  const [name, setName] = useState('Transient Retry Demo');
  const [type, setType] = useState('flaky-task');
  const [payload, setPayload] = useState('{\n  "simulateTransientFailure": true,\n  "example": "value"\n}');
  const [priority, setPriority] = useState<JobPriority>('normal');
  const [scheduleMode, setScheduleMode] = useState<'now' | 'delay' | 'datetime'>('now');
  const [delaySeconds, setDelaySeconds] = useState(0);
  const [scheduledAt, setScheduledAt] = useState(defaultFutureDatetime);
  const [maxAttempts, setMaxAttempts] = useState(5);
  const [backoffType, setBackoffType] = useState<BackoffType>('exponential');
  const [backoffDelayMs, setBackoffDelayMs] = useState(2000);
  const [idempotencyKey, setIdempotencyKey] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const applyPreset = (preset: JobPreset) => {
    setSelectedPreset(preset.id);
    setName(preset.name);
    setType(preset.type);
    setPriority(preset.priority);
    setDelaySeconds(preset.delaySeconds);
    setScheduleMode(preset.delaySeconds > 0 ? 'delay' : 'now');
    setMaxAttempts(preset.maxAttempts);
    setBackoffType(preset.backoffType);
    setBackoffDelayMs(preset.backoffDelayMs);
    setPayload(JSON.stringify(preset.payload, null, 2));
    setError(null);
  };

  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    let parsedPayload: unknown;
    try {
      parsedPayload = JSON.parse(payload);
    } catch {
      setError('Payload must be valid JSON');
      return;
    }
    if (typeof parsedPayload !== 'object' || parsedPayload === null || Array.isArray(parsedPayload)) {
      setError('Payload must be a JSON object');
      return;
    }

    let runAtIso: string | undefined;
    let delayMs: number | undefined;
    if (scheduleMode === 'delay' && delaySeconds > 0) {
      delayMs = delaySeconds * 1000;
    } else if (scheduleMode === 'datetime') {
      const target = new Date(scheduledAt);
      if (Number.isNaN(target.getTime()) || target.getTime() <= Date.now()) {
        setError('Scheduled date & time must be in the future');
        return;
      }
      runAtIso = target.toISOString();
    }

    setSubmitting(true);
    try {
      const job = await jobsApi.create({
        name: name.trim() || undefined,
        type: type.trim(),
        payload: parsedPayload as Record<string, unknown>,
        priority,
        delayMs,
        runAt: runAtIso,
        maxAttempts,
        backoffType,
        backoffDelayMs,
        idempotencyKey: idempotencyKey.trim() || undefined,
      });
      navigate(`/jobs/${job._id}`);
    } catch (err: any) {
      if (!err?.response) {
        setError('Cannot reach API server. Check that the backend server is running.');
      } else {
        const firstErr = err?.response?.data?.errors?.[0]?.message;
        setError(firstErr || err?.response?.data?.message || 'Failed to create job');
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="mx-auto max-w-2xl px-6 py-10">
      <h1 className="font-display text-2xl font-semibold">Create Job</h1>
      <p className="mt-1 text-sm text-muted">
        Pick a preset or configure priority, scheduling, backoff policy, and idempotency.
      </p>

      <div className="mt-6">
        <p className="mb-2 text-xs font-mono uppercase tracking-wider text-muted">Quick Presets</p>
        <div className="flex flex-wrap gap-2">
          {PRESETS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              onClick={() => applyPreset(preset)}
              className={clsx(
                'rounded-lg border px-3 py-1.5 text-xs font-medium transition',
                selectedPreset === preset.id
                  ? 'border-accent bg-accent/15 text-accent'
                  : 'border-border bg-surface text-muted hover:text-fg'
              )}
            >
              {preset.label}
            </button>
          ))}
        </div>
      </div>

      <form onSubmit={onSubmit} className="mt-6 space-y-4 rounded-2xl border border-border bg-surface p-6">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs font-mono uppercase text-muted">Job Name</label>
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Monthly Billing Report"
              maxLength={140}
              className="w-full rounded-lg border border-border bg-surface2 px-3 py-2 outline-none focus:border-accent"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-mono uppercase text-muted">Job Type / Handler</label>
            <input
              value={type}
              onChange={(e) => { setSelectedPreset(''); setType(e.target.value); }}
              required
              className="w-full rounded-lg border border-border bg-surface2 px-3 py-2 font-mono text-sm outline-none focus:border-accent"
            />
          </div>
        </div>

        <div className="grid grid-cols-2 gap-4 sm:grid-cols-3">
          <div>
            <label className="mb-1 block text-xs font-mono uppercase text-muted">Priority</label>
            <select
              value={priority}
              onChange={(e) => setPriority(e.target.value as JobPriority)}
              className="w-full rounded-lg border border-border bg-surface2 px-3 py-2 text-sm"
            >
              <option value="critical">Critical</option>
              <option value="high">High</option>
              <option value="normal">Normal</option>
              <option value="low">Low</option>
            </select>
          </div>
          <div>
            <label className="mb-1 block text-xs font-mono uppercase text-muted">Max Attempts</label>
            <input
              type="number"
              min={1}
              max={10}
              value={maxAttempts}
              onChange={(e) => setMaxAttempts(Math.min(10, Math.max(1, Number(e.target.value) || 1)))}
              className="w-full rounded-lg border border-border bg-surface2 px-3 py-2 text-sm"
            />
          </div>
          <div className="col-span-2 sm:col-span-1">
            <label className="mb-1 block text-xs font-mono uppercase text-muted">Backoff Strategy</label>
            <select
              value={backoffType}
              onChange={(e) => setBackoffType(e.target.value as BackoffType)}
              className="w-full rounded-lg border border-border bg-surface2 px-3 py-2 text-sm"
            >
              <option value="exponential">Exponential</option>
              <option value="fixed">Fixed</option>
            </select>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs font-mono uppercase text-muted">Schedule</label>
            <select
              value={scheduleMode}
              onChange={(e) => setScheduleMode(e.target.value as 'now' | 'delay' | 'datetime')}
              className="w-full rounded-lg border border-border bg-surface2 px-3 py-2 text-sm"
            >
              <option value="now">Run immediately</option>
              <option value="delay">Delay (seconds)</option>
              <option value="datetime">Specific date & time</option>
            </select>
          </div>

          {scheduleMode === 'delay' && (
            <div>
              <label className="mb-1 block text-xs font-mono uppercase text-muted">Delay (seconds)</label>
              <input
                type="number"
                min={1}
                max={2_592_000}
                value={delaySeconds}
                onChange={(e) => setDelaySeconds(Math.min(2_592_000, Math.max(0, Number(e.target.value) || 0)))}
                className="w-full rounded-lg border border-border bg-surface2 px-3 py-2 text-sm"
              />
            </div>
          )}

          {scheduleMode === 'datetime' && (
            <div>
              <label className="mb-1 block text-xs font-mono uppercase text-muted">Execution Date & Time</label>
              <input
                type="datetime-local"
                value={scheduledAt}
                onChange={(e) => setScheduledAt(e.target.value)}
                className="w-full rounded-lg border border-border bg-surface2 px-3 py-2 text-sm"
              />
            </div>
          )}

          {scheduleMode === 'now' && (
            <div>
              <label className="mb-1 block text-xs font-mono uppercase text-muted">Backoff Base Delay (ms)</label>
              <input
                type="number"
                min={200}
                max={300_000}
                value={backoffDelayMs}
                onChange={(e) => setBackoffDelayMs(Math.min(300_000, Math.max(200, Number(e.target.value) || 2000)))}
                className="w-full rounded-lg border border-border bg-surface2 px-3 py-2 text-sm"
              />
            </div>
          )}
        </div>

        <div>
          <div className="mb-1 flex items-center justify-between">
            <label className="block text-xs font-mono uppercase text-muted">Idempotency Key (Optional)</label>
            <button
              type="button"
              onClick={() => setIdempotencyKey(`idem_${crypto.randomUUID().slice(0, 12)}`)}
              className="font-mono text-[11px] text-accent hover:underline"
            >
              Generate key
            </button>
          </div>
          <input
            value={idempotencyKey}
            onChange={(e) => setIdempotencyKey(e.target.value)}
            placeholder="Prevents duplicate jobs on network retries"
            maxLength={128}
            className="w-full rounded-lg border border-border bg-surface2 px-3 py-2 font-mono text-xs outline-none focus:border-accent"
          />
        </div>

        <div>
          <label className="mb-1 block text-xs font-mono uppercase text-muted">Payload (JSON)</label>
          <textarea
            value={payload}
            onChange={(e) => setPayload(e.target.value)}
            rows={6}
            className="w-full rounded-lg border border-border bg-surface2 px-3 py-2 font-mono text-sm outline-none focus:border-accent"
          />
        </div>

        {error && <p className="text-sm text-danger">{error}</p>}

        <button
          disabled={submitting}
          className="w-full rounded-lg bg-accent py-2.5 font-medium text-on-accent transition hover:bg-accent/90 disabled:opacity-50"
        >
          {submitting
            ? 'Submitting...'
            : scheduleMode === 'now'
              ? 'Enqueue Job'
              : 'Schedule Job'}
        </button>
      </form>
    </div>
  );
}
