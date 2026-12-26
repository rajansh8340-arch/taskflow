import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Badge } from '../components/Badge';
import { StatCard } from '../components/StatCard';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { ThemeProvider, useTheme } from '../context/ThemeContext';
import NewJob from '../pages/NewJob';

function ThemeProbe() {
  const { theme, toggleTheme } = useTheme();
  return (
    <button type="button" onClick={toggleTheme}>
      mode:{theme}
    </button>
  );
}

describe('QueueFlow Client Components', () => {
  beforeEach(() => {
    localStorage.clear();
    document.documentElement.classList.add('dark');
  });

  afterEach(() => {
    cleanup();
  });

  it('renders Badge labels for priority, status, and health states', () => {
    render(
      <>
        <Badge value="critical" />
        <Badge value="dead_letter" />
        <Badge value="healthy" />
      </>
    );

    expect(screen.getByText('critical')).toBeInTheDocument();
    expect(screen.getByText('dead letter')).toBeInTheDocument();
    expect(screen.getByText('healthy')).toBeInTheDocument();
  });

  it('renders StatCard value and optional hint', () => {
    render(<StatCard label="Success Rate" value="98.5%" hint="120 total jobs" accent />);
    expect(screen.getByText('Success Rate')).toBeInTheDocument();
    expect(screen.getByText('98.5%')).toBeInTheDocument();
    expect(screen.getByText('120 total jobs')).toBeInTheDocument();
  });

  it('handles ConfirmDialog open, confirm, and cancel callbacks', () => {
    const onConfirm = vi.fn();
    const onCancel = vi.fn();

    const { rerender } = render(
      <ConfirmDialog
        open={false}
        title="Pause Queue?"
        description="Stops processing."
        onConfirm={onConfirm}
        onCancel={onCancel}
      />
    );
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    rerender(
      <ConfirmDialog
        open={true}
        title="Pause Queue?"
        description="Stops processing."
        confirmLabel="Pause Now"
        destructive
        onConfirm={onConfirm}
        onCancel={onCancel}
      />
    );
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    fireEvent.click(screen.getByText('Pause Now'));
    expect(onConfirm).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByText('Cancel'));
    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  it('toggles dark and light themes and persists preference to localStorage', () => {
    render(
      <ThemeProvider>
        <ThemeProbe />
      </ThemeProvider>
    );

    const btn = screen.getByRole('button');
    expect(btn).toHaveTextContent('mode:dark');
    expect(document.documentElement.classList.contains('dark')).toBe(true);

    fireEvent.click(btn);
    expect(btn).toHaveTextContent('mode:light');
    expect(document.documentElement.classList.contains('dark')).toBe(false);
    expect(localStorage.getItem('qf_theme')).toBe('light');
  });

  it('applies job presets and validates JSON payload in NewJob', () => {
    const queryClient = new QueryClient();
    render(
      <MemoryRouter>
        <QueryClientProvider client={queryClient}>
          <NewJob />
        </QueryClientProvider>
      </MemoryRouter>
    );

    fireEvent.click(screen.getByText('Send Email'));
    expect(screen.getByDisplayValue('send-email')).toBeInTheDocument();
    expect(screen.getByDisplayValue('User Onboarding Email')).toBeInTheDocument();

    const textarea = screen.getByDisplayValue(/"developer@queueflow\.dev"/);
    fireEvent.change(textarea, { target: { value: '{invalid json' } });
    fireEvent.click(screen.getByRole('button', { name: /Enqueue Job/i }));
    expect(screen.getByText('Payload must be valid JSON')).toBeInTheDocument();
  });
});
