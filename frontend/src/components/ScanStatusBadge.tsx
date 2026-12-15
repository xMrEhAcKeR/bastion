import type { ScanJobStatus, ScanStatus } from "@/lib/types";

const RUNNING: ScanStatus[] = ["pending", "cloning", "indexing", "scanning", "normalizing", "ai_reviewing"];

const LABELS: Partial<Record<ScanStatus, string>> = {
  ai_reviewing: "AI review",
  normalizing: "Normalizing",
};

export function ScanStatusBadge({ status }: { status: ScanStatus }) {
  const running = RUNNING.includes(status);
  const tone =
    status === "completed"
      ? "badge--ok"
      : status === "failed"
        ? "badge--bad"
        : running
          ? "badge--accent"
          : "badge--neutral";

  return (
    <span className={`badge ${tone}`}>
      {running && <span className="dot dot--pulse" style={{ background: "currentColor" }} aria-hidden />}
      {LABELS[status] ?? status.replace(/_/g, " ")}
    </span>
  );
}

export function JobStatusBadge({ status }: { status: ScanJobStatus }) {
  const tone =
    status === "completed"
      ? "badge--ok"
      : status === "failed"
        ? "badge--bad"
        : status === "running"
          ? "badge--accent"
          : "badge--neutral";

  return (
    <span className={`badge ${tone}`}>
      {status === "running" && (
        <span className="dot dot--pulse" style={{ background: "currentColor" }} aria-hidden />
      )}
      {status}
    </span>
  );
}
