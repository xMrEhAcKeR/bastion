"use client";

import { useState } from "react";
import { clearScanDatabase } from "@/lib/api";

export function ClearDatabasePanel() {
  const [confirming, setConfirming] = useState(false);
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function handleClear() {
    setLoading(true);
    setError(null);
    setMessage(null);
    try {
      const result = await clearScanDatabase();
      setMessage(result.message);
      setConfirming(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to clear the database");
    } finally {
      setLoading(false);
    }
  }

  return (
    <section className="card">
      <div className="card-head">
        <div>
          <h2 className="card-title">Local data</h2>
          <p className="card-sub">
            Scans, findings, and cloned repositories live on this machine only. Your .env is not
            touched.
          </p>
        </div>
      </div>

      {message && (
        <div className="callout callout--ok">
          <p className="callout-body" style={{ marginTop: 0 }}>
            {message}
          </p>
        </div>
      )}
      {error && (
        <div className="callout callout--bad">
          <p className="callout-body" style={{ marginTop: 0 }}>
            {error}
          </p>
        </div>
      )}

      {confirming ? (
        <div className="callout callout--bad mt-3">
          <div>
            <p className="callout-title">Delete every scan and finding?</p>
            <p className="callout-body">This cannot be undone.</p>
            <div className="callout-actions">
              <button type="button" className="btn btn--danger" onClick={handleClear} disabled={loading}>
                {loading ? "Clearing…" : "Delete everything"}
              </button>
              <button
                type="button"
                className="btn btn--ghost"
                onClick={() => setConfirming(false)}
                disabled={loading}
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      ) : (
        <button type="button" className="btn btn--danger mt-3" onClick={() => setConfirming(true)}>
          Clear scan database
        </button>
      )}
    </section>
  );
}
