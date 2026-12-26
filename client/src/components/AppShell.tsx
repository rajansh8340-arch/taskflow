import { ReactNode, useState } from 'react';
import { Link, NavLink, useNavigate } from 'react-router-dom';
import clsx from 'clsx';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { useSocketStatus } from '../hooks/useSocket';

const NAV_ITEMS = [
  { to: '/dashboard', label: 'Dashboard', icon: 'M3 13h8V3H3v10zm0 8h8v-6H3v6zm10 0h8V11h-8v10zm0-18v6h8V3h-8z' },
  { to: '/jobs', label: 'Jobs', icon: 'M4 6h16M4 12h16M4 18h10' },
  { to: '/scheduled', label: 'Scheduled', icon: 'M12 6v6l4 2m6-2a10 10 0 11-20 0 10 10 0 0120 0z' },
  { to: '/dlq', label: 'Dead Letter', icon: 'M12 9v4m0 4h.01M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z' },
  { to: '/workers', label: 'Workers', icon: 'M5 12h14M5 6h14a1 1 0 011 1v3a1 1 0 01-1 1H5a1 1 0 01-1-1V7a1 1 0 011-1zm0 8h14a1 1 0 011 1v3a1 1 0 01-1 1H5a1 1 0 01-1-1v-3a1 1 0 011-1z' },
  { to: '/queue', label: 'Queue Controls', icon: 'M10 9v6m4-6v6m7-3a9 9 0 11-18 0 9 9 0 0118 0z' },
  { to: '/analytics', label: 'Analytics', icon: 'M18 20V10M12 20V4M6 20v-6' },
];

export function AppShell({ children }: { children: ReactNode }) {
  const { user, logout } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const connected = useSocketStatus();
  const navigate = useNavigate();
  const [mobileOpen, setMobileOpen] = useState(false);

  const themeButton = (
    <button
      type="button"
      onClick={toggleTheme}
      aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}
      title={`Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`}
      className="rounded-lg border border-border bg-surface2/70 p-2 text-muted transition hover:text-fg"
    >
      {theme === 'dark' ? (
        <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M12 3v1m0 16v1m8.66-10h-1M4.34 12h-1m15.07 6.07l-.7-.7M6.34 6.34l-.7-.7m12.02 0l-.7.7M6.34 17.66l-.7.7M16 12a4 4 0 11-8 0 4 4 0 018 0z" />
        </svg>
      ) : (
        <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M21 12.79A9 9 0 1111.21 3 7 7 0 0021 12.79z" />
        </svg>
      )}
    </button>
  );

  if (!user) {
    return (
      <div className="min-h-screen bg-ink text-fg">
        <header className="flex items-center justify-between border-b border-border bg-surface/80 px-6 py-3.5 backdrop-blur">
          <Link to="/" className="flex items-center gap-2.5">
            <span className="h-2.5 w-2.5 rounded-full bg-accent shadow-[0_0_10px_rgb(var(--qf-accent))]" />
            <span className="font-display text-lg font-semibold tracking-tight">QueueFlow</span>
          </Link>
          {themeButton}
        </header>
        {children}
      </div>
    );
  }

  const sidebarNav = (
    <div className="flex h-full flex-col justify-between p-4">
      <div>
        <Link to="/dashboard" onClick={() => setMobileOpen(false)} className="flex items-center gap-2.5 px-2 py-1.5">
          <span className="h-2.5 w-2.5 rounded-full bg-accent shadow-[0_0_10px_rgb(var(--qf-accent))]" />
          <span className="font-display text-lg font-semibold tracking-tight text-fg">QueueFlow</span>
        </Link>

        <Link
          to="/jobs/new"
          onClick={() => setMobileOpen(false)}
          className="mt-5 flex w-full items-center justify-center gap-1.5 rounded-xl bg-accent px-3 py-2.5 text-sm font-semibold text-on-accent shadow-sm transition hover:opacity-90"
        >
          <span>+</span>
          <span>Create Job</span>
        </Link>

        <nav className="mt-6 space-y-1">
          {NAV_ITEMS.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.to === '/jobs'}
              onClick={() => setMobileOpen(false)}
              className={({ isActive }) =>
                clsx(
                  'flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition-colors',
                  isActive
                    ? 'border border-border bg-surface2 text-fg'
                    : 'border border-transparent text-muted hover:bg-surface2/60 hover:text-fg'
                )
              }
            >
              <svg className="h-4 w-4 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
                <path strokeLinecap="round" strokeLinejoin="round" d={item.icon} />
              </svg>
              <span>{item.label}</span>
            </NavLink>
          ))}
        </nav>
      </div>

      <div className="rounded-xl border border-border bg-surface2/50 p-3 text-xs">
        <div className="flex items-center justify-between">
          <span className="font-mono uppercase text-muted">Role</span>
          <span className="rounded border border-border bg-surface px-1.5 py-0.5 font-mono uppercase text-fg">
            {user.role}
          </span>
        </div>
        <button
          onClick={async () => {
            await logout();
            navigate('/login');
          }}
          className="mt-3 w-full rounded-lg border border-border py-1.5 text-center font-medium text-muted transition hover:border-danger/40 hover:text-danger"
        >
          Sign out
        </button>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen bg-ink text-fg">
      <aside className="hidden w-60 shrink-0 border-r border-border bg-surface lg:block">
        <div className="sticky top-0 h-screen overflow-y-auto">{sidebarNav}</div>
      </aside>

      {mobileOpen && (
        <div className="fixed inset-0 z-40 flex lg:hidden">
          <div className="fixed inset-0 bg-black/60 backdrop-blur-sm" onClick={() => setMobileOpen(false)} />
          <aside className="relative z-10 h-full w-64 border-r border-border bg-surface">{sidebarNav}</aside>
        </div>
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-20 flex items-center justify-between border-b border-border bg-surface/85 px-4 py-3 backdrop-blur sm:px-6">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              aria-label="Open navigation menu"
              className="rounded-lg border border-border p-1.5 text-muted hover:text-fg lg:hidden"
            >
              <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M4 6h16M4 12h16M4 18h16" />
              </svg>
            </button>
            <span className="font-display text-sm font-semibold text-fg lg:hidden">QueueFlow</span>
            <span
              className={clsx(
                'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-mono',
                connected
                  ? 'border-accent/30 bg-accent/10 text-accent'
                  : 'border-accent2/30 bg-accent2/10 text-accent2'
              )}
            >
              <span className={clsx('h-1.5 w-1.5 rounded-full', connected ? 'animate-pulse bg-accent' : 'bg-accent2')} />
              {connected ? 'LIVE STREAM' : 'CONNECTING'}
            </span>
          </div>

          <div className="flex items-center gap-2.5">
            {themeButton}
          </div>
        </header>

        <main className="flex-1 animate-qf-in">{children}</main>
      </div>
    </div>
  );
}
