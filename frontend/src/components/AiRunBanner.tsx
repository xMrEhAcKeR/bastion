"use client";

import { useEffect, useState } from "react";
import { getScan, runScanTriage } from "@/lib/api";
import type { AiTriageRunMeta } from "@/lib/types";
import type { AiReviewStats } from "@/lib/ai-utils";

const POLL_MS = 2000;

/**
 * Surfaces the scan's AI triage run, which the API reports but nothing used to show.
 * Handles the "N findings never got reviewed" case the 50-per-run cap creates, and
 * carries the reviewer's own progress through the verdict queue.
 */
export function AiRunBanner({
  scanId,
  stats,
  run,
  onUpdate,
  onReviewQueue,
}: {
  scanId: string;
  stats: AiReviewStats;
  run?: AiTriageRunMeta | null;
  onUpdate: () => void;
  onReviewQueue?: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const running = run?.status === "running";
  const failed = run?.status === "failed";
  const decided = stats.accepted + stats.rejected;
  const queueTotal = decided + stats.needsVerdict;

  useEffect(() => {
    if (!running) return;
    const poll = setInterval(() => {
      void getScan(scanId)
        .then((scan) => {
          if (scan.ai_triage_run?.status !== "running") onUpdate();
        })
        .catch(() => undefined);
    }, POLL_MS);
    return () => clearInterval(poll);
  }, [running, scanId, onUpdate]);

  async function reviewPending() {
    setBusy(true);
    setError(null);
    try {
      await runScanTriage(scanId);
      onUpdate();
    } catch (err) {
      setError(err instanceof Error ? err.message : "AI review failed");
    } finally {
      setBusy(false);
    }
  }

  if (!failed && stats.pending === 0 && !running) {
    if (queueTotal === 0) return null;

    const complete = stats.needsVerdict === 0;
    return (
      <div className={`ai-banner ai-banner--strip ${complete ? "ai-banner--ok" : ""}`}>
        <span className={`dot ${complete ? "dot--ok" : "dot--warn"}`} aria-hidden />
        <span>
          {complete ? (
            <>
              All {queueTotal} AI suggestion{queueTotal === 1 ? "" : "s"} decided —{" "}
              {stats.accepted} accepted, {stats.rejected} rejected
            </>
          ) : (
            <>
              <strong className="text-primary num">{stats.needsVerdict}</strong> of{" "}
              <span className="num">{queueTotal}</span> AI suggestions still need your decision
            </>
          )}
        </span>
        <span className="ai-progress" aria-hidden>
          <span
            className="ai-progress-fill"
            style={{ width: `${queueTotal > 0 ? (decided / queueTotal) * 100 : 0}%` }}
          />
        </span>
        <span className="ai-banner-actions">
          {!complete && onReviewQueue && (
            <button type="button" className="btn btn--sm" onClick={onReviewQueue}>
              Work the verdict queue
            </button>
          )}
          <span className="kbd-hint">
            <span className="kbd">a</span> accept <span className="kbd">r</span> reject
          </span>
        </span>
      </div>
    );
  }

  return (
    <div className={`ai-banner ai-banner--strip ${failed ? "ai-banner--bad" : ""}`}>
      <span className={`dot ${running ? "dot--pulse" : failed ? "dot--bad" : "dot--warn"}`} aria-hidden />
      <span>
        {running
          ? run?.message || "Local AI review in progress…"
          : failed
            ? run?.message || "AI review failed for this scan."
            : `${stats.pending} finding${stats.pending === 1 ? " was" : "s were"} never AI reviewed — ${stats.pending === 1 ? "it carries" : "they carry"} scanner severity only.`}
      </span>
      {run && run.total > 0 && (
        <span className="num text-faint">
          {run.triaged}/{run.total}
          {run.errors > 0 && ` · ${run.errors} error${run.errors === 1 ? "" : "s"}`}
        </span>
      )}
      {error && <span style={{ color: "var(--bad)" }}>{error}</span>}
      {!running && (
        <span className="ai-banner-actions">
          <button type="button" className="btn btn--sm" onClick={reviewPending} disabled={busy}>
            {busy ? "Starting…" : failed ? "Retry AI review" : `Review ${stats.pending} pending`}
          </button>
        </span>
      )}
    </div>
  );
}
