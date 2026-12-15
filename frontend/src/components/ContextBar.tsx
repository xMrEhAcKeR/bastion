import Link from "next/link";

/**
 * Chrome row 2. Every screen renders one directly under the top bar: where you
 * are, how you get back, and the state that qualifies everything below it.
 */
export function ContextBar({
  back,
  title,
  meta,
  children,
}: {
  back?: { href: string; label: string };
  title: React.ReactNode;
  meta?: React.ReactNode;
  children?: React.ReactNode;
}) {
  return (
    <div className="contextbar">
      {back && (
        <Link href={back.href} className="contextbar-back">
          <span aria-hidden>←</span>
          {back.label}
        </Link>
      )}
      <div className="contextbar-id">
        <h1 className="contextbar-title">{title}</h1>
      </div>
      {meta && <div className="contextbar-meta">{meta}</div>}
      {children && <div className="contextbar-right">{children}</div>}
    </div>
  );
}

/** "12 of 49 decided" plus a bar — the session's own progress, not the scan's. */
export function SessionProgress({
  decided,
  total,
  label = "decided",
}: {
  decided: number;
  total: number;
  label?: string;
}) {
  const pct = total > 0 ? Math.round((decided / total) * 100) : 0;
  return (
    <span
      className="session"
      role="progressbar"
      aria-valuenow={decided}
      aria-valuemin={0}
      aria-valuemax={total}
      aria-label={`${decided} of ${total} ${label}`}
    >
      <span>
        <strong className="text-primary">{decided}</strong> of {total} {label}
      </span>
      <span className="session-track" aria-hidden>
        <span className="session-fill" style={{ width: `${pct}%` }} />
      </span>
    </span>
  );
}
