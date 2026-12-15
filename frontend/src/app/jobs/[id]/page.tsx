"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useParams } from "next/navigation";
import { getJob, type JobDetail } from "@/lib/api";
import { displayRepoName } from "@/lib/url-utils";
import { formatRelativeTime } from "@/lib/format";
import { addCounts, severityWeight, toCounts, totalOf } from "@/lib/severity";
import { diagnose } from "@/lib/diagnose";
import { ContextBar, SessionProgress } from "@/components/ContextBar";
import { JobStatusBadge, ScanStatusBadge } from "@/components/ScanStatusBadge";
import { SeverityBar } from "@/components/SeverityBadge";

export default function JobPage() {
  const params = useParams();
  const jobId = params.id as string;
  const [job, setJob] = useState<JobDetail | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      setJob(await getJob(jobId));
      // A successful retry has to clear the failure, or "Try again" looks broken.
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load this batch");
    }
  }, [jobId]);

  useEffect(() => {
    let cancelled = false;
    void getJob(jobId)
      .then((data) => {
        if (!cancelled) setJob(data);
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : "Failed to load this batch");
      });
    return () => {
      cancelled = true;
    };
  }, [jobId]);

  const running = job?.status === "running" || job?.status === "pending";

  useEffect(() => {
    if (!running) return;
    const poll = setInterval(() => void refresh(), 3000);
    return () => clearInterval(poll);
  }, [running, refresh]);

  /** Roll-up across the batch — the reason to run one in the first place. */
  const rollup = useMemo(() => {
    const repos = job?.repos ?? [];
    let counts = toCounts({});
    for (const repo of repos) counts = addCounts(counts, toCounts(repo.finding_counts));

    const ranked = [...repos].sort(
      (a, b) =>
        severityWeight(toCounts(b.finding_counts)) - severityWeight(toCounts(a.finding_counts)),
    );

    return {
      counts,
      ranked,
      clean: repos.filter((r) => r.status === "completed" && totalOf(r.finding_counts) === 0).length,
    };
  }, [job]);

  if (error) {
    return (
      <>
        <ContextBar back={{ href: "/reviews", label: "Reviews" }} title="Batch unavailable" />
        <div className="view view--narrow">
          <div className="callout callout--bad">
            <div>
              <p className="callout-title">This batch could not be loaded</p>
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

  if (!job) {
    return (
      <>
        <ContextBar back={{ href: "/reviews", label: "Reviews" }} title="Loading batch…" />
        <div className="view view--wide">
          <div className="skeleton" style={{ height: "5rem" }} />
          <div className="skeleton mt-4" style={{ height: "18rem" }} />
        </div>
      </>
    );
  }

  const done = job.completed_repos + job.failed_repos;

  return (
    <>
      <ContextBar
        back={{ href: "/reviews", label: "Reviews" }}
        title="Batch review"
        meta={
          <>
            <JobStatusBadge status={job.status} />
            <span className="num">{job.total_repos} repositories</span>
            <span>{formatRelativeTime(job.created_at)}</span>
            {job.failed_repos > 0 && (
              <span style={{ color: "var(--warn)" }} className="num">
                {job.failed_repos} failed
              </span>
            )}
          </>
        }
      >
        <SessionProgress decided={done} total={job.total_repos} label="finished" />
      </ContextBar>

      <div className="view view--wide">
        {running && (
          <p className="mb-4 text-xs text-muted">
            Repositories run in parallel; this page refreshes every 3 seconds. Finished repositories
            are already reviewable below.
          </p>
        )}

        {job.error && (
          <div className="callout callout--bad mb-4">
            <div className="min-w-0 flex-1">
              <p className="callout-title">This batch stopped early</p>
              <p className="callout-body">{job.error}</p>
              <p className="callout-body">
                Repositories that finished before the failure are listed below; the rest were never
                scanned.
              </p>
            </div>
          </div>
        )}

        <div className="stats">
          <div className="stat stat--critical">
            <p className="stat-value">{rollup.counts.critical}</p>
            <p className="stat-label">Critical</p>
          </div>
          <div className="stat stat--high">
            <p className="stat-value">{rollup.counts.high}</p>
            <p className="stat-label">High</p>
          </div>
          <div className="stat">
            <p className="stat-value">{totalOf(rollup.counts)}</p>
            <p className="stat-label">Findings</p>
          </div>
          <div className="stat stat--ok">
            <p className="stat-value">{rollup.clean}</p>
            <p className="stat-label">Clean repos</p>
          </div>
          <div className="stat">
            <p className="stat-value">{job.failed_repos}</p>
            <p className="stat-label">Failed</p>
          </div>
        </div>

        {totalOf(rollup.counts) > 0 && (
          <div className="card mt-4">
            <h2 className="section-label">Severity across the batch</h2>
            <div className="mt-3">
              <SeverityBar counts={rollup.counts} />
            </div>
          </div>
        )}

        <div className="section-head">
          <h2 className="section-label">Repository queue — worst first</h2>
          <span className="text-xs text-faint">
            Each repository is its own triage queue. Open the worst one first.
          </span>
        </div>

        <div className="qlist">
          {rollup.ranked.map((repo, i) => {
            const total = totalOf(repo.finding_counts);
            return (
              <div key={repo.scan_id} className="qrow">
                <span className="qrow-rank num">{String(i + 1).padStart(2, "0")}</span>
                <span className="qrow-name">
                  <Link href={`/scan/${repo.scan_id}`} className="table-link">
                    {displayRepoName(repo.repo_url)}
                  </Link>
                  {repo.error && (
                    /* Diagnosed, not raw stderr — the reviewer needs to know whether this
                       is worth retrying, and the original text stays on the scan itself. */
                    <span className="table-sub" style={{ color: "var(--bad)" }} title={repo.error}>
                      {diagnose(repo.error).title}
                    </span>
                  )}
                </span>
                <span>
                  <ScanStatusBadge status={repo.status} />
                </span>
                <span className="qrow-bar">
                  {total > 0 ? (
                    <SeverityBar counts={repo.finding_counts} showCounts={false} />
                  ) : (
                    <span className="text-xs text-faint">
                      {repo.status === "completed" ? "clean" : "—"}
                    </span>
                  )}
                </span>
                <span className="qrow-total num">{total || "—"}</span>
                <Link href={`/scan/${repo.scan_id}`} className="btn btn--sm">
                  {total > 0 ? "Triage" : "Open"}
                </Link>
              </div>
            );
          })}
        </div>
      </div>
    </>
  );
}
