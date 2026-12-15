import Link from "next/link";
import { diagnose } from "@/lib/diagnose";

export function ScanErrorPanel({ error, partial }: { error: string; partial?: boolean }) {
  const d = diagnose(error);

  return (
    <div className="callout callout--bad">
      <div className="min-w-0 flex-1">
        <p className="callout-title">{d.title}</p>
        <p className="callout-body">{d.body}</p>
        {partial && (
          <p className="callout-body" style={{ color: "var(--warn)" }}>
            Findings collected before the failure are shown below — treat them as incomplete.
          </p>
        )}
        {d.fix && <pre className="code-block">{d.fix}</pre>}
        <details className="mt-2">
          <summary className="cursor-pointer text-xs text-faint hover:text-muted">
            Raw error
          </summary>
          <pre className="code-block">{error}</pre>
        </details>
        {d.action && (
          <div className="callout-actions">
            <Link href={d.action.href} className="btn btn--sm">
              {d.action.label}
            </Link>
          </div>
        )}
      </div>
    </div>
  );
}
