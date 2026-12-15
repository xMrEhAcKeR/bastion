"use client";

import { useEffect, useState } from "react";
import { listScanners } from "@/lib/api";
import type { ScannerStatus } from "@/lib/types";

export function ScannerPanel() {
  const [scanners, setScanners] = useState<ScannerStatus[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    void listScanners()
      .then((list) => {
        if (!cancelled) setScanners(list);
      })
      .catch(() => {
        if (!cancelled) setScanners([]);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const ready = scanners.filter((s) => s.available).length;
  const allReady = scanners.length > 0 && ready === scanners.length;

  return (
    <section className="card">
      <div className="card-head">
        <div>
          <h2 className="card-title">Scanners</h2>
          <p className="card-sub">
            Each engine covers a different class of issue. Missing engines silently reduce coverage.
          </p>
        </div>
        <span className={`badge ${allReady ? "badge--ok" : ready > 0 ? "badge--warn" : "badge--bad"}`}>
          {ready}/{scanners.length || "—"} ready
        </span>
      </div>

      {loading ? (
        <div className="skeleton" style={{ height: "6rem" }} />
      ) : (
        <table className="table">
          <thead>
            <tr>
              <th>Engine</th>
              <th>Covers</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody>
            {scanners.map((scanner) => (
              <tr key={scanner.name}>
                <td className="font-medium text-primary">{scanner.label}</td>
                <td className="text-muted">{scanner.description}</td>
                <td>
                  <span className={`badge ${scanner.available ? "badge--ok" : "badge--warn"}`}>
                    {scanner.available ? "ready" : "not installed"}
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      {!allReady && !loading && (
        <pre className="code-block">brew install gitleaks semgrep{"\n"}pip install pip-audit</pre>
      )}
    </section>
  );
}
