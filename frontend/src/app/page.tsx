"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { listScans, type ScanSummary } from "@/lib/api";
import { displayRepoName } from "@/lib/url-utils";
import { formatRelativeTime } from "@/lib/format";
import { totalOf } from "@/lib/severity";
import { Composer } from "@/components/Composer";
import { ScanStatusBadge } from "@/components/ScanStatusBadge";
import { SeverityBar } from "@/components/SeverityBadge";

export default function NewReviewPage() {
  const [recent, setRecent] = useState<ScanSummary[] | null>(null);

  useEffect(() => {
    let cancelled = false;
    void listScans()
      .then((scans) => {
        if (!cancelled) setRecent(scans);
      })
      .catch(() => {
        if (!cancelled) setRecent([]);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <>
      <Composer />

      <div className="composer-recent">
        <div className="section-head" style={{ marginTop: 0 }}>
          <h2 className="section-label">Recent reviews</h2>
          <Link href="/reviews" className="text-xs text-accent">
            All reviews →
          </Link>
        </div>

        {recent === null ? (
          <div className="skeleton" style={{ height: "8rem" }} />
        ) : recent.length === 0 ? (
          <div className="card">
            <p className="empty-body">
              No reviews on this machine yet. The first one you run will appear here.
            </p>
          </div>
        ) : (
          <table className="table">
            <thead>
              <tr>
                <th>Repository</th>
                <th style={{ width: "9rem" }}>Status</th>
                <th style={{ width: "13rem" }}>Findings</th>
                <th style={{ width: "6rem" }}>When</th>
              </tr>
            </thead>
            <tbody>
              {recent.slice(0, 6).map((scan) => (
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
                      <span className="text-xs text-faint">none</span>
                    )}
                  </td>
                  <td className="text-xs text-faint">{formatRelativeTime(scan.created_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </>
  );
}
