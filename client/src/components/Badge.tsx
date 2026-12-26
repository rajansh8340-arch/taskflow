import clsx from 'clsx';

const STATUS_STYLES: Record<string, string> = {
  pending: 'bg-surface2 text-muted border-border',
  scheduled: 'bg-indigo-500/10 text-indigo-300 border-indigo-500/30',
  queued: 'bg-blue-500/10 text-blue-300 border-blue-500/30',
  running: 'bg-accent2/10 text-accent2 border-accent2/30 animate-pulse',
  completed: 'bg-accent/10 text-accent border-accent/30',
  failed: 'bg-danger/10 text-danger border-danger/30',
  dead_letter: 'bg-red-900/40 text-red-300 border-red-700/50',
  cancelled: 'bg-surface2 text-muted border-border',
  critical: 'bg-red-600/20 text-red-300 border-red-500/40',
  high: 'bg-danger/10 text-danger border-danger/30',
  normal: 'bg-accent2/10 text-accent2 border-accent2/30',
  medium: 'bg-accent2/10 text-accent2 border-accent2/30',
  low: 'bg-surface2 text-muted border-border',
  online: 'bg-accent/10 text-accent border-accent/30',
  offline: 'bg-surface2 text-muted border-border',
  busy: 'bg-accent2/10 text-accent2 border-accent2/30',
  healthy: 'bg-accent/10 text-accent border-accent/30',
  degraded: 'bg-accent2/10 text-accent2 border-accent2/30',
  created: 'bg-surface2 text-fg border-border',
  scheduled_event: 'bg-indigo-500/10 text-indigo-300 border-indigo-500/30',
  rescheduled: 'bg-indigo-500/10 text-indigo-300 border-indigo-500/30',
  started: 'bg-accent2/10 text-accent2 border-accent2/30',
  retry: 'bg-amber-500/10 text-amber-300 border-amber-500/30',
  recovered: 'bg-amber-500/10 text-amber-300 border-amber-500/30',
};

export function Badge({ value }: { value: string }) {
  return (
    <span
      className={clsx(
        'inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-mono uppercase tracking-wide',
        STATUS_STYLES[value] || 'bg-surface2 text-muted border-border'
      )}
    >
      {value.replace('_', ' ')}
    </span>
  );
}
