"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { listJobs, listScans, type JobSummary, type ScanSummary } from "@/lib/api";
import { displayRepoName } from "@/lib/url-utils";
import { formatRelativeTime } from "@/lib/format";
import { addCounts, toCounts, totalOf } from "@/lib/severity";
import { ContextBar } from "@/components/ContextBar";
import { JobStatusBadge, ScanStatusBadge } from "@/components/ScanStatusBadge";
import { SeverityBar } from "@/components/SeverityBadge";

type Filter = "all" | "single" | "batch";

export default function ReviewsPage() {
  const [scans, setScans] = useState<ScanSummary[] | null>(null);
  const [jobs, setJobs] = useState<JobSummary[]>([]);
  const [loadError, setLoadError] = useState(false);
  const [filter, setFilter] = useState<Filter>("all");

  useEffect(() => {
    let cancelled = false;
    void Promise.allSettled([listScans(), listJobs()]).then(([scanResult, jobResult]) => {
      if (cancelled) return;
      setScans(scanResult.status === "fulfilled" ? scanResult.value : []);
      setJobs(jobResult.status === "fulfilled" ? jobResult.value : []);
      setLoadError(scanResult.status === "rejected" || jobResult.status === "rejected");
    });
    return () => {
      cancelled = true;
    };
  }, []);

  /** Scans that belong to a batch are represented by their job row, not individually. */
  const standalone = useMemo(() => (scans ?? []).filter((scan) => !scan.job_id), [scans]);

  const totals = useMemo(() => {
    let counts = toCounts({});
    for (const scan of scans ?? []) counts = addCounts(counts, toCounts(scan.finding_counts));
    return counts;
  }, [scans]);

  const showJobs = filter !== "single" && jobs.length > 0;
  const showScans = filter !== "batch";

  return (
    <>
      <ContextBar
        title="Reviews"
        meta={<span>Every scan and batch run on this machine</span>}
      >
        {jobs.length > 0 && (
          <div className="segmented" role="group" aria-label="Review type">
            {(["all", "single", "batch"] as Filter[]).map((f) => (
              <button
                key={f}
                type="button"
                aria-pressed={filter === f}
                className={filter === f ? "is-active" : ""}
                onClick={() => setFilter(f)}
              >
                {f === "all" ? "Everything" : f === "single" ? "Single repo" : "Batches"}
              </button>
            ))}
          </div>
        )}
        <Link href="/" className="btn btn--sm btn--primary">
          New review
        </Link>
      </ContextBar>

      <div className="view view--wide">
        {loadError && (
          <div className="callout callout--warn mb-4">
            <div>
              <p className="callout-title">This list may be incomplete</p>
              <p className="callout-body">
                One of the two list endpoints did not answer, so scans or batches may be missing.
                Reload once the backend is up.
              </p>
            </div>
          </div>
        )}

        <div className="stats">
          <div className="stat">
            <p className="stat-value">{scans?.length ?? "—"}</p>
            <p className="stat-label">Scans</p>
          </div>
          <div className="stat">
            <p className="stat-value">{jobs.length}</p>
            <p className="stat-label">Batches</p>
          </div>
          <div className="stat stat--critical">
            <p className="stat-value">{totals.critical}</p>
            <p className="stat-label">Critical</p>
          </div>
          <div className="stat stat--high">
            <p className="stat-value">{totals.high}</p>
            <p className="stat-label">High</p>
          </div>
          <div className="stat">
            <p className="stat-value">{totalOf(totals)}</p>
            <p className="stat-label">Findings</p>
          </div>
        </div>

        {showJobs && (
          <>
            <div className="section-head">
              <h2 className="section-label">Batches</h2>
            </div>
            <table className="table">
              <thead>
                <tr>
                  <th>Batch</th>
                  <th style={{ width: "9rem" }}>Status</th>
                  <th style={{ width: "12rem" }}>Progress</th>
                  <th style={{ width: "6rem" }}>When</th>
                </tr>
              </thead>
              <tbody>
                {jobs.map((job) => {
                  const done = job.completed_repos + job.failed_repos;
                  const pct = job.total_repos > 0 ? (done / job.total_repos) * 100 : 0;
                  return (
                    <tr key={job.id}>
                      <td>
                        <Link href={`/jobs/${job.id}`} className="table-link">
                          {job.total_repos} repositories
                        </Link>
                        {job.failed_repos > 0 && (
                          <span className="table-sub" style={{ color: "var(--warn)" }}>
                            {job.failed_repos} failed
                          </span>
                        )}
                      </td>
                      <td>
                        <JobStatusBadge status={job.status} />
                      </td>
                      <td>
                        <div className="progress">
                          <div className="progress-fill" style={{ width: `${pct}%` }} />
                        </div>
                        <span className="table-sub num">
                          {done}/{job.total_repos}
                        </span>
                      </td>
                      <td className="text-xs text-faint">{formatRelativeTime(job.created_at)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </>
        )}

        {showScans && (
          <>
            <div className="section-head">
              <h2 className="section-label">Single-repository scans</h2>
            </div>
            {scans === null ? (
              <div className="skeleton" style={{ height: "10rem" }} />
            ) : standalone.length === 0 ? (
              <div className="card">
                <p className="empty-body">
                  No standalone scans yet.{" "}
                  <Link href="/" className="text-accent">
                    Start one →
                  </Link>
                </p>
              </div>
            ) : (
              <table className="table">
                <thead>
                  <tr>
                    <th>Repository</th>
                    <th style={{ width: "9rem" }}>Status</th>
                    <th style={{ width: "14rem" }}>Findings</th>
                    <th style={{ width: "5rem" }}>Files</th>
                    <th style={{ width: "6rem" }}>When</th>
                  </tr>
                </thead>
                <tbody>
                  {standalone.map((scan) => (
                    <tr key={scan.id}>
                      <td>
                        <Link href={`/scan/${scan.id}`} className="table-link">
                          {displayRepoName(scan.repo_url)}
                        </Link>
                        {scan.branch && <span className="table-sub mono">{scan.branch}</span>}
                      </td>
                      <td>
                        <ScanStatusBadge status={scan.status} />
                      </td>
                      <td>
                        {totalOf(scan.finding_counts) > 0 ? (
                          <SeverityBar counts={scan.finding_counts} showCounts={false} />
                        ) : (
                          <span className="text-xs text-faint">
                            {scan.status === "completed" ? "clean" : "—"}
                          </span>
                        )}
                      </td>
                      <td className="num text-xs text-muted">{scan.files_indexed || "—"}</td>
                      <td className="text-xs text-faint">{formatRelativeTime(scan.created_at)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </>
        )}
      </div>
    </>
  );
}
