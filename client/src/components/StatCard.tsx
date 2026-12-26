import clsx from 'clsx';

type Tone = 'default' | 'accent' | 'warning' | 'danger';

const TONE_TEXT: Record<Tone, string> = {
  default: 'text-fg',
  accent: 'text-accent',
  warning: 'text-accent2',
  danger: 'text-danger',
};

export function StatCard({
  label,
  value,
  hint,
  accent,
  tone = 'default',
}: {
  label: string;
  value: string | number;
  hint?: string;
  accent?: boolean;
  tone?: Tone;
}) {
  const resolvedTone = accent ? 'accent' : tone;
  return (
    <div className="rounded-xl border border-border bg-surface p-4 transition-colors hover:border-border/80">
      <p className="text-xs font-mono uppercase tracking-wider text-muted">{label}</p>
      <p className={clsx('mt-2 font-display text-3xl font-semibold', TONE_TEXT[resolvedTone])}>
        {value}
      </p>
      {hint && <p className="mt-1 text-xs text-muted">{hint}</p>}
    </div>
  );
}
