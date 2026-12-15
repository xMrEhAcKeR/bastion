"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { getAiStatus, listScanners, listTokens } from "@/lib/api";
import type { AiStatus, ScannerStatus } from "@/lib/types";
import { GITLAB_HOST } from "@/lib/url-utils";

export type ReadinessState = {
  loading: boolean;
  tokenOk: boolean;
  ai: AiStatus | null;
  scanners: ScannerStatus[];
  aiOk: boolean;
  scannersReady: number;
  allScannersReady: boolean;
  blocking: boolean;
  refresh: () => void;
};

/** Single source of truth for "can this machine run a review right now". */
export function useReadiness(): ReadinessState {
  const [loading, setLoading] = useState(true);
  const [tokenOk, setTokenOk] = useState(false);
  const [ai, setAi] = useState<AiStatus | null>(null);
  const [scanners, setScanners] = useState<ScannerStatus[]>([]);

  const [nonce, setNonce] = useState(0);

  useEffect(() => {
    let cancelled = false;
    void Promise.allSettled([listTokens(), getAiStatus(), listScanners()]).then(
      ([tokens, aiStatus, scannerList]) => {
        if (cancelled) return;
        setTokenOk(tokens.status === "fulfilled" && tokens.value.some((t) => t.configured));
        setAi(aiStatus.status === "fulfilled" ? aiStatus.value : null);
        setScanners(scannerList.status === "fulfilled" ? scannerList.value : []);
        setLoading(false);
      },
    );
    return () => {
      cancelled = true;
    };
  }, [nonce]);

  const refresh = useCallback(() => {
    setLoading(true);
    setNonce((n) => n + 1);
  }, []);

  const aiOk = Boolean(ai?.enabled && ai.reachable && ai.model_ready);
  const scannersReady = scanners.filter((s) => s.available).length;

  return {
    loading,
    tokenOk,
    ai,
    scanners,
    aiOk,
    scannersReady,
    allScannersReady: scanners.length > 0 && scannersReady === scanners.length,
    // AI is a hard gate on the backend; a missing token only blocks private repos.
    blocking: !aiOk || scannersReady === 0,
    refresh,
  };
}

function tone(ok: boolean, partial = false): string {
  if (ok) return "dot--ok";
  return partial ? "dot--warn" : "dot--bad";
}

type Item = { id: string; label: string; ok: boolean; partial: boolean; value: string; detail: string };

function readinessItems(state: ReadinessState): Item[] {
  return [
    {
      id: "ai",
      label: "AI review",
      ok: state.aiOk,
      partial: false,
      value: state.aiOk ? (state.ai?.model ?? "ready") : "blocked",
      detail: state.ai?.message ?? "Cannot reach the AI status endpoint.",
    },
    {
      id: "scanners",
      label: "Scanners",
      ok: state.allScannersReady,
      partial: state.scannersReady > 0,
      value: `${state.scannersReady}/${state.scanners.length}`,
      detail:
        state.scanners.length === 0
          ? "Scanner status unavailable."
          : state.scanners
              .map((s) => `${s.label}: ${s.available ? "ready" : "not installed"}`)
              .join(" · "),
    },
    {
      id: "token",
      label: "GitLab token",
      ok: state.tokenOk,
      partial: true,
      value: state.tokenOk ? "set" : "unset",
      detail: state.tokenOk
        ? `Token configured for ${GITLAB_HOST}.`
        : "Public repositories only. Add SCA_GITLAB_TOKEN to .env for private ones.",
    },
  ];
}

/**
 * Readiness in the top bar: a one-line verdict on every screen that opens the
 * breakdown. It lost its rail, not its visibility.
 */
export function ReadinessChip() {
  const state = useReadiness();
  const [open, setOpen] = useState(false);
  const hostRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    function onPointer(event: MouseEvent) {
      if (!hostRef.current?.contains(event.target as Node)) setOpen(false);
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setOpen(false);
        buttonRef.current?.focus();
      }
    }
    document.addEventListener("mousedown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const items = readinessItems(state);
  const failing = items.filter((i) => !i.ok && !i.partial).length;
  const warning = items.filter((i) => !i.ok && i.partial).length;

  const label = state.loading
    ? "Checking…"
    : state.blocking
      ? `${failing || 1} blocking`
      : warning > 0
        ? `Ready · ${warning} note${warning === 1 ? "" : "s"}`
        : "Ready";

  return (
    <div className="popover-host" ref={hostRef}>
      <button
        ref={buttonRef}
        type="button"
        className="chip-button"
        aria-expanded={open}
        aria-haspopup="dialog"
        onClick={() => setOpen((v) => !v)}
      >
        <span
          className={`dot ${state.loading ? "dot--pulse" : tone(!state.blocking, warning > 0)}`}
          aria-hidden
        />
        <span className="topbar-label">{label}</span>
        <span className="sr-only">Machine readiness: {label}</span>
      </button>

      {open && (
        <div className="popover" role="dialog" aria-label="Machine readiness">
          <div className="popover-head">
            <span className="section-label">Readiness</span>
            <button
              type="button"
              className="btn btn--sm btn--ghost"
              onClick={state.refresh}
              disabled={state.loading}
            >
              {state.loading ? "Checking…" : "Re-check"}
            </button>
          </div>

          <div className="ready-list">
            {items.map((item) => (
              <div key={item.id} className="ready-item" style={{ alignItems: "flex-start" }}>
                <span className={`dot ${tone(item.ok, item.partial)}`} style={{ marginTop: "0.3125rem" }} aria-hidden />
                <span className="ready-item-label" style={{ whiteSpace: "normal" }}>
                  {item.label}
                  <span className="table-sub">{item.detail}</span>
                </span>
                <span className="ready-item-value">{item.value}</span>
              </div>
            ))}
          </div>

          <div className="popover-foot">
            <span>
              {state.blocking ? "Reviews cannot start until this is fixed." : "This machine can run a review."}
            </span>
            <Link href="/settings" className="text-accent" onClick={() => setOpen(false)}>
              Settings →
            </Link>
          </div>
        </div>
      )}
    </div>
  );
}

/** Full readiness breakdown for the settings screen. */
export function ReadinessPanel() {
  const state = useReadiness();

  return (
    <section className="card">
      <div className="card-head">
        <div>
          <h2 className="card-title">Readiness</h2>
          <p className="card-sub">
            {state.blocking
              ? "Reviews cannot start until the blocking checks pass."
              : "This machine can run a review."}
          </p>
        </div>
        <button type="button" className="btn btn--sm" onClick={state.refresh} disabled={state.loading}>
          {state.loading ? "Checking…" : "Re-check"}
        </button>
      </div>

      <div className="ready-list">
        <div className="ready-item">
          <span className={`dot ${tone(state.aiOk)}`} aria-hidden />
          <span className="ready-item-label">
            AI review
            <span className="table-sub">{state.ai?.message ?? "Status unavailable"}</span>
          </span>
          <span className="badge badge--neutral">{state.ai?.model ?? "—"}</span>
        </div>

        <div className="ready-item">
          <span className={`dot ${tone(state.allScannersReady, state.scannersReady > 0)}`} aria-hidden />
          <span className="ready-item-label">
            Scanners
            <span className="table-sub">
              {state.scanners.map((s) => `${s.label} ${s.available ? "✓" : "✗"}`).join("  ")}
            </span>
          </span>
          <span className="ready-item-value num">
            {state.scannersReady}/{state.scanners.length}
          </span>
        </div>

        <div className="ready-item">
          <span className={`dot ${tone(state.tokenOk, true)}`} aria-hidden />
          <span className="ready-item-label">
            GitLab token
            <span className="table-sub">
              {state.tokenOk ? `Configured for ${GITLAB_HOST}` : "Not set — public repositories only"}
            </span>
          </span>
        </div>
      </div>
    </section>
  );
}
