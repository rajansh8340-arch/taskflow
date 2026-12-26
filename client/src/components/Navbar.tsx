import { Link, NavLink, useNavigate } from 'react-router-dom';
import clsx from 'clsx';
import { useAuth } from '../context/AuthContext';
import { useSocketStatus } from '../hooks/useSocket';

export function Navbar() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const connected = useSocketStatus();

  const navLinkClass = ({ isActive }: { isActive: boolean }) =>
    clsx(
      'rounded-lg px-3 py-1.5 text-sm transition-colors',
      isActive ? 'border border-border bg-surface2 text-fg' : 'text-muted hover:text-fg'
    );

  return (
    <nav className="sticky top-0 z-10 flex items-center justify-between border-b border-border bg-ink/90 px-6 py-3.5 backdrop-blur">
      <div className="flex items-center gap-4">
        <Link to="/" className="flex items-center gap-2.5">
          <span className="h-2.5 w-2.5 rounded-full bg-accent shadow-[0_0_10px_#5EEAD4]" />
          <span className="font-display text-lg font-semibold tracking-tight">QueueFlow</span>
        </Link>
        {user && (
          <span
            title={connected ? 'Realtime Socket.IO connected' : 'Socket.IO disconnected'}
            className={clsx(
              'hidden items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-mono sm:inline-flex',
              connected
                ? 'border-accent/30 bg-accent/10 text-accent'
                : 'border-accent2/30 bg-accent2/10 text-accent2'
            )}
          >
            <span className={clsx('h-1.5 w-1.5 rounded-full', connected ? 'animate-pulse bg-accent' : 'bg-accent2')} />
            {connected ? 'LIVE' : 'CONNECTING'}
          </span>
        )}
      </div>

      {user && (
        <div className="flex items-center gap-2 text-sm">
          <NavLink to="/dashboard" className={navLinkClass}>Dashboard</NavLink>
          <NavLink to="/jobs" className={navLinkClass} end>Jobs</NavLink>
          <NavLink to="/scheduled" className={navLinkClass}>Scheduled</NavLink>
          <NavLink to="/dlq" className={navLinkClass}>DLQ</NavLink>
          <NavLink to="/workers" className={navLinkClass}>Workers</NavLink>
          <NavLink to="/queue" className={navLinkClass}>Queue</NavLink>
          <NavLink to="/analytics" className={navLinkClass}>Analytics</NavLink>
          <Link to="/jobs/new" className="ml-1 rounded-lg bg-accent px-3.5 py-1.5 font-medium text-on-accent transition hover:bg-accent/90">
            + New Job
          </Link>
          <span className="hidden rounded border border-border bg-surface px-2 py-0.5 font-mono text-[11px] uppercase text-muted md:inline">
            {user.role}
          </span>
          <button
            onClick={async () => {
              await logout();
              navigate('/login');
            }}
            className="rounded-lg px-2.5 py-1.5 text-muted transition hover:text-danger"
          >
            Logout
          </button>
        </div>
      )}
    </nav>
  );
}
