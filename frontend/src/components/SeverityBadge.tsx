import type { Severity } from "@/lib/types";

export function SeverityBadge({ severity }: { severity: Severity }) {
  return <span className={`badge badge--${severity}`}>{severity}</span>;
}

/** Inline severity distribution — proportional bar plus labelled counts. */
export function SeverityBar({
  counts,
  showCounts = true,
}: {
  counts: Record<string, number>;
  showCounts?: boolean;
}) {
  const order: Severity[] = ["critical", "high", "medium", "low", "info"];
  const total = order.reduce((sum, s) => sum + (counts[s] ?? 0), 0);

  if (total === 0) {
    return <p className="text-xs text-faint">No findings</p>;
  }

  return (
    <div className="flex flex-col gap-2">
      <div className="sevbar" role="img" aria-label={`${total} findings by severity`}>
        {order.map((severity) => {
          const n = counts[severity] ?? 0;
          if (n === 0) return null;
          return (
            <span
              key={severity}
              className={`sevbar-${severity}`}
              style={{ width: `${(n / total) * 100}%` }}
            />
          );
        })}
      </div>
      {showCounts && (
        <div className="sevcounts">
          {order.map((severity) => {
            const n = counts[severity] ?? 0;
            if (n === 0) return null;
            return (
              <span key={severity} className="sevcount">
                <span className={`dot dot--${severity}`} aria-hidden />
                {n} {severity}
              </span>
            );
          })}
        </div>
      )}
    </div>
  );
}
