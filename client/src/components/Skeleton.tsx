export function StatCardSkeleton({ count = 4 }: { count?: number }) {
  return (
    <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
      {Array.from({ length: count }).map((_, idx) => (
        <div key={idx} className="animate-pulse rounded-xl border border-border bg-surface p-4">
          <div className="h-3 w-20 rounded bg-surface2" />
          <div className="mt-3 h-8 w-16 rounded bg-surface2" />
        </div>
      ))}
    </div>
  );
}

export function TableSkeleton({ rows = 5, cols = 6 }: { rows?: number; cols?: number }) {
  return (
    <>
      {Array.from({ length: rows }).map((_, rIdx) => (
        <tr key={rIdx} className="border-t border-border bg-surface">
          {Array.from({ length: cols }).map((__, cIdx) => (
            <td key={cIdx} className="px-4 py-3.5">
              <div className="h-4 w-full max-w-[120px] animate-pulse rounded bg-surface2" />
            </td>
          ))}
        </tr>
      ))}
    </>
  );
}

export function CardSkeleton({ count = 3 }: { count?: number }) {
  return (
    <div className="space-y-3">
      {Array.from({ length: count }).map((_, idx) => (
        <div key={idx} className="animate-pulse rounded-xl border border-border bg-surface p-5">
          <div className="h-4 w-48 rounded bg-surface2" />
          <div className="mt-2 h-3 w-72 rounded bg-surface2" />
        </div>
      ))}
    </div>
  );
}
