"use client";

import { useRouter } from "next/navigation";
import Link from "next/link";
import { FormEvent, useMemo, useRef, useState } from "react";
import { createJob, createScan } from "@/lib/api";
import { GITLAB_HOST, isValidRepoUrl, normalizeRepoUrl, parseRepoUrls } from "@/lib/url-utils";
import { BastionLogo } from "./BastionLogo";
import { useReadiness } from "./Readiness";

type Mode = "single" | "batch";

/**
 * The start screen does one thing: take a repository and run a review. One centred
 * input, batch as a mode rather than a second form, one primary action.
 */
export function Composer() {
  const router = useRouter();
  const readiness = useReadiness();
  const [mode, setMode] = useState<Mode>("single");
  const [url, setUrl] = useState("");
  const [urlsText, setUrlsText] = useState("");
  const [branch, setBranch] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const singleValid = isValidRepoUrl(url);
  const batch = useMemo(() => parseRepoUrls(urlsText), [urlsText]);
  const blocked = readiness.blocking;

  const canSubmit =
    !blocked && !loading && (mode === "single" ? singleValid : batch.valid.length > 0);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setLoading(true);
    try {
      if (mode === "single") {
        const scan = await createScan(normalizeRepoUrl(url), branch.trim() || undefined, "gitlab");
        router.push(`/scan/${scan.id}`);
        return;
      }
      const job = await createJob("batch", batch.valid);
      router.push(`/jobs/${job.id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to start the review");
      setLoading(false);
    }
  }

  return (
    <div className="composer">
      <div className="composer-mark">
        <BastionLogo size="lg" />
      </div>
      <h1 className="composer-title">Review a repository</h1>
      <p className="composer-sub">
        Clone, run every installed scanner, then have a local model triage what comes back.
        Self-hosted GitLab only — {GITLAB_HOST}.
      </p>

      <div className="composer-modes">
        <div className="segmented" role="group" aria-label="Review scope">
          <button
            type="button"
            aria-pressed={mode === "single"}
            className={mode === "single" ? "is-active" : ""}
            onClick={() => {
              setMode("single");
              setError(null);
            }}
          >
            One repository
          </button>
          <button
            type="button"
            aria-pressed={mode === "batch"}
            className={mode === "batch" ? "is-active" : ""}
            onClick={() => {
              setMode("batch");
              setError(null);
            }}
          >
            Batch
          </button>
        </div>
      </div>

      <form onSubmit={handleSubmit} className="composer-form">
        {mode === "single" ? (
          <>
            <label className="sr-only" htmlFor="repo-url">
              Repository URL
            </label>
            <input
              id="repo-url"
              ref={inputRef}
              className="input composer-input mono"
              placeholder={`https://${GITLAB_HOST}/group/project`}
              value={url}
              onChange={(e) => {
                setUrl(e.target.value);
                setError(null);
              }}
              autoComplete="off"
              spellCheck={false}
              autoFocus
              aria-describedby="repo-url-hint"
            />
            <div className="composer-row">
              <input
                id="repo-branch"
                className="input mono"
                style={{ maxWidth: "12rem" }}
                placeholder="branch (default)"
                aria-label="Branch — optional, defaults to the repository default"
                value={branch}
                onChange={(e) => setBranch(e.target.value)}
                autoComplete="off"
                spellCheck={false}
              />
              <button type="submit" className="btn btn--primary btn--lg" disabled={!canSubmit}>
                {loading ? "Starting…" : "Run review"}
              </button>
            </div>
            <p id="repo-url-hint" className="field-hint" style={{ marginTop: "0.5rem" }}>
              {url && !singleValid
                ? `Needs a ${GITLAB_HOST} URL with a group and a project.`
                : `Paste a ${GITLAB_HOST} project URL. Branch is optional.`}
            </p>
          </>
        ) : (
          <>
            <label className="field-label" htmlFor="repo-urls">
              Repository URLs — one per line
            </label>
            <textarea
              id="repo-urls"
              className="input mt-1.5"
              rows={7}
              placeholder={`https://${GITLAB_HOST}/group/service-a\nhttps://${GITLAB_HOST}/group/service-b`}
              value={urlsText}
              onChange={(e) => {
                setUrlsText(e.target.value);
                setError(null);
              }}
              spellCheck={false}
            />
            <div className="composer-row">
              <span className="field-hint">
                {batch.valid.length} queued
                {batch.invalid > 0 && (
                  <span style={{ color: "var(--warn)" }}>
                    {" "}
                    · {batch.invalid} skipped (not {GITLAB_HOST})
                  </span>
                )}
                {batch.valid.length > 1 && " · repos run in parallel, findings stay per repo"}
              </span>
              <button
                type="submit"
                className="btn btn--primary btn--lg"
                style={{ marginLeft: "auto" }}
                disabled={!canSubmit}
              >
                {loading ? "Starting…" : `Run ${batch.valid.length || ""} reviews`.trim()}
              </button>
            </div>
          </>
        )}

        {blocked && !readiness.loading && (
          <div className="callout callout--warn mt-4">
            <div>
              <p className="callout-title">Not ready to scan</p>
              <p className="callout-body">
                {!readiness.aiOk
                  ? (readiness.ai?.message ?? "Local AI review is unavailable.")
                  : "No scanners are installed, so there is nothing to run."}
              </p>
              <div className="callout-actions">
                <Link href="/settings" className="btn btn--sm">
                  Fix in settings
                </Link>
                <button type="button" className="btn btn--sm btn--ghost" onClick={readiness.refresh}>
                  Re-check
                </button>
              </div>
            </div>
          </div>
        )}

        {error && (
          <div className="callout callout--bad mt-4">
            <div>
              <p className="callout-title">Could not start the review</p>
              <p className="callout-body">{error}</p>
            </div>
          </div>
        )}
      </form>

      <p className="composer-foot">
        Clone → scan → local AI triage. Nothing leaves this machine.
      </p>
    </div>
  );
}
