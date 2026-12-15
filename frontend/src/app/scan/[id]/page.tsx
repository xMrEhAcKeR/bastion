"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { useParams } from "next/navigation";
import { getScan, wsUrl, type ScanDetail } from "@/lib/api";
import { displayRepoName } from "@/lib/url-utils";
import { formatRelativeTime } from "@/lib/format";
import { decidedCount } from "@/lib/ai-utils";
import { totalOf } from "@/lib/severity";
import { prefersReducedMotion } from "@/lib/scroll";
import { ContextBar, SessionProgress } from "@/components/ContextBar";
import { ReviewConsole } from "@/components/ReviewConsole";
import { DEFAULT_FILTER, type QueueFilter } from "@/lib/queue";
import { ScanLog, ScanPipeline } from "@/components/ScanPipeline";
import { ScanErrorPanel } from "@/components/ScanErrorPanel";
import { ScanStatusBadge } from "@/components/ScanStatusBadge";

const TERMINAL = ["completed", "failed", "cancelled"];

function formatDuration(seconds: number | null | undefined): string | null {
  if (seconds == null) return null;
  if (seconds < 60) return `${seconds}s`;
  return `${Math.floor(seconds / 60)}m ${Math.round(seconds % 60)}s`;
}

export default function ScanPage() {
  const params = useParams();
  const scanId = params.id as string;
  const [scan, setScan] = useState<ScanDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [logs, setLogs] = useState<string[]>([]);
  const [showLog, setShowLog] = useState(true);
  // The queue filter lives here, not in the console: it is chrome-level state that
  // decides what the filmstrip represents, so it renders in the context bar.
  const [filter, setFilter] = useState<QueueFilter>(DEFAULT_FILTER);
  const logRef = useRef<HTMLDivElement>(null);

  const refresh = useCallback(async () => {
    try {
      const data = await getScan(scanId);
      setScan(data);
      setLogs(data.progress_log);
      // A successful retry has to clear the failure, or "Try again" looks broken.
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load this scan");
    }
  }, [scanId]);

  useEffect(() => {
    let cancelled = false;
    void getScan(scanId)
      .then((data) => {
        if (cancelled) return;
        setScan(data);
        setLogs(data.progress_log);
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : "Failed to load this scan");
      });
    return () => {
      cancelled = true;
    };
  }, [scanId]);

  const inProgress = scan != null && !TERMINAL.includes(scan.status);

  useEffect(() => {
    if (!scanId) return;
    const socket = new WebSocket(wsUrl(scanId));
    socket.onmessage = (event) => {
      try {
        const data = JSON.parse(event.data);
        if (data.message) setLogs((prev) => [...prev.slice(-99), data.message]);
        if (data.status === "completed" || data.status === "failed") void refresh();
        else if (data.status) {
          setScan((prev) => (prev ? { ...prev, status: data.status, progress_step: data.step } : prev));
        }
      } catch {
        /* keep the socket alive on malformed frames */
      }
    };
    return () => socket.close();
  }, [scanId, refresh]);

  useEffect(() => {
    if (!inProgress) return;
    const poll = setInterval(() => void refresh(), 4000);
    return () => clearInterval(poll);
  }, [inProgress, refresh]);

  useEffect(() => {
    if (!showLog || !logRef.current) return;
    logRef.current.scrollTo({
      top: logRef.current.scrollHeight,
      behavior: prefersReducedMotion() ? "instant" : "smooth",
    });
  }, [logs, showLog]);

  if (error) {
    return (
      <>
        <ContextBar back={{ href: "/reviews", label: "Reviews" }} title="Review unavailable" />
        <div className="view view--narrow">
          <div className="callout callout--bad">
            <div>
              <p className="callout-title">This review could not be loaded</p>
              <p className="callout-body">{error}</p>
              <div className="callout-actions">
                <button type="button" className="btn btn--sm" onClick={() => void refresh()}>
                  Try again
                </button>
                <Link href="/reviews" className="btn btn--sm">
                  All reviews
                </Link>
              </div>
            </div>
          </div>
        </div>
      </>
    );
  }

  if (!scan) {
    return (
      <>
        <ContextBar title="Loading review…" />
        <div className="view view--wide">
          <div className="skeleton" style={{ height: "2rem", width: "16rem" }} />
          <div className="skeleton mt-4" style={{ height: "24rem" }} />
        </div>
      </>
    );
  }

  const duration = formatDuration(scan.duration_seconds);
  const total = totalOf(scan.finding_counts);
  // Findings are persisted before the AI stage, so a late failure can still leave results worth reading.
  const hasSalvageableFindings = scan.status === "failed" && scan.findings.length > 0;
  const showsQueue = scan.status === "completed" || hasSalvageableFindings;
  // A scan started by a batch is not listed on /reviews — send the reviewer back to its batch.
  const back = scan.job_id
    ? { href: `/jobs/${scan.job_id}`, label: "Batch" }
    : { href: "/reviews", label: "Reviews" };

  const contextBar = (
    <ContextBar
      back={back}
      title={displayRepoName(scan.repo_url)}
      meta={
        <>
          <ScanStatusBadge status={scan.status} />
          {scan.branch && <span className="mono">{scan.branch}</span>}
          <span>{formatRelativeTime(scan.created_at)}</span>
          {duration && <span>{duration}</span>}
          {(scan.files_indexed ?? 0) > 0 && <span className="num">{scan.files_indexed} files</span>}
          {scan.status === "completed" && (
            <span className="num">
              {total} finding{total === 1 ? "" : "s"}
            </span>
          )}
        </>
      }
    >
      {scan.findings.length > 0 && (
        <SessionProgress decided={decidedCount(scan.findings)} total={scan.findings.length} />
      )}
    </ContextBar>
  );

  if (showsQueue) {
    return (
      <div className="workspace">
        {contextBar}
        {scan.status === "failed" && scan.error && (
          <div className="view view--wide" style={{ paddingBottom: 0, paddingTop: "0.75rem" }}>
            <ScanErrorPanel error={scan.error} partial={hasSalvageableFindings} />
          </div>
        )}
        <div className="console-wrap">
          <ReviewConsole
            scan={scan}
            onUpdate={refresh}
            filter={filter}
            onFilterChange={setFilter}
          />
        </div>
      </div>
    );
  }

  return (
    <>
      {contextBar}
      <div className="view view--wide">
        {inProgress && (
          <div className="card">
            <div className="grid gap-6 md:grid-cols-[17rem_1fr]">
              <ScanPipeline currentStep={scan.progress_step || "clone"} status={scan.status} />
              <div>
                <div className="card-head" style={{ marginBottom: "0.5rem" }}>
                  <h2 className="section-label">Activity</h2>
                  <button
                    type="button"
                    className="btn btn--sm btn--ghost"
                    onClick={() => setShowLog((v) => !v)}
                    aria-expanded={showLog}
                  >
                    {showLog ? "Hide" : "Show"}
                  </button>
                </div>
                {showLog && (
                  <div ref={logRef} className="log scroll">
                    {logs.map((line, i) => (
                      <div key={`${i}-${line}`} className="log-line">
                        <span className="log-line-num">{String(i + 1).padStart(2, "0")}</span>
                        <span>{line}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {scan.status === "failed" && scan.error && (
          <ScanErrorPanel error={scan.error} partial={false} />
        )}

        {!inProgress && scan.status !== "completed" && logs.length > 0 && (
          <details className="card mt-4">
            <summary className="cursor-pointer text-xs text-faint">Scan log</summary>
            <div className="mt-3">
              <ScanLog lines={logs} />
            </div>
          </details>
        )}
      </div>
    </>
  );
}
