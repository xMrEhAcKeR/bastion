"use client";

import { useCallback, useEffect, useState } from "react";
import { getAiStatus } from "@/lib/api";
import type { AiStatus } from "@/lib/types";

export function AiStatusPanel() {
  const [status, setStatus] = useState<AiStatus | null>(null);
  const [loading, setLoading] = useState(true);

  const [nonce, setNonce] = useState(0);

  useEffect(() => {
    let cancelled = false;
    void getAiStatus()
      .then((value) => {
        if (!cancelled) setStatus(value);
      })
      .catch(() => {
        if (!cancelled) setStatus(null);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [nonce]);

  const recheck = useCallback(() => {
    setLoading(true);
    setNonce((n) => n + 1);
  }, []);

  const ready = Boolean(status?.enabled && status.reachable && status.model_ready);

  return (
    <section className="card">
      <div className="card-head">
        <div>
          <h2 className="card-title">Local AI review</h2>
          <p className="card-sub">
            Every scan is triaged by a model running on this machine. No code leaves the network.
          </p>
        </div>
        <span className={`badge ${ready ? "badge--ok" : "badge--bad"}`}>
          {loading ? "checking" : ready ? "ready" : "not ready"}
        </span>
      </div>

      <div className="detail-grid">
        <div>
          <dt className="section-label">Model</dt>
          <dd className="mono mt-1 text-xs text-muted">{status?.model ?? "—"}</dd>
        </div>
        <div>
          <dt className="section-label">Reachable</dt>
          <dd className="mt-1 text-xs text-muted">{status?.reachable ? "yes" : "no"}</dd>
        </div>
        <div>
          <dt className="section-label">Model loaded</dt>
          <dd className="mt-1 text-xs text-muted">{status?.model_ready ? "yes" : "no"}</dd>
        </div>
      </div>

      {status?.message && (
        <div className={`callout mt-4 ${ready ? "callout--ok" : "callout--bad"}`}>
          <div>
            <p className="callout-body" style={{ marginTop: 0 }}>
              {status.message}
            </p>
            {!ready && (
              <pre className="code-block">{`ollama pull ${status.model}\nollama serve`}</pre>
            )}
          </div>
        </div>
      )}

      <div className="mt-4 flex items-center gap-2">
        <button type="button" className="btn btn--sm" onClick={recheck} disabled={loading}>
          {loading ? "Checking…" : "Re-check"}
        </button>
        <span className="text-xs text-faint">
          Configure with SCA_OLLAMA_MODEL and SCA_OLLAMA_BASE_URL in .env, then restart the backend.
        </span>
      </div>
    </section>
  );
}
