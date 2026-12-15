"use client";

import { useMemo } from "react";
import type { Finding } from "@/lib/types";
import { hasSeverityChange } from "@/lib/ai-utils";
import { parseAdvisories, parseDependencyChain } from "@/lib/advisory";
import { isSerializedBlob, splitFilePath } from "@/lib/finding-display";
import { AdvisoryList } from "./AdvisoryList";
import { AiTriagePanel } from "./AiTriagePanel";
import { CategoryBadge } from "./CategoryBadge";
import { CodeSnippet } from "./CodeSnippet";
import { ConfidenceBadge } from "./ConfidenceBadge";
import { SeverityBadge } from "./SeverityBadge";
import { ArrowRightIcon } from "./ui/Icons";

/**
 * One finding, full width, nothing competing with it. Reading order is deliberate and
 * always the same: identity → location → evidence → why it matters → remediation →
 * the model's opinion → provenance. Nothing about "who said this" is more than one
 * scroll away, and the decision dock below never leaves the screen.
 */
export function FindingStage({ finding }: { finding: Finding }) {
  const severityChanged = hasSeverityChange(finding);
  const advisories = useMemo(
    () => (finding.description ? parseAdvisories(finding.description) : null),
    [finding.description],
  );
  // npm audit's transitive findings carry only the chain of packages the vulnerability
  // reaches this project through. Read it as a chain, not as a sentence.
  const dependencyChain = useMemo(
    () => (!advisories && finding.description ? parseDependencyChain(finding.description) : null),
    [advisories, finding.description],
  );

  const { directory, filename } = splitFilePath(finding.file ?? "");

  return (
    <article className="stage-inner">
      <header className="stage-head">
        <div className="stage-badges">
          <span className={`stage-sev stage-sev--${finding.severity}`}>
            <span className={`dot dot--${finding.severity}`} aria-hidden />
            {finding.severity}
          </span>
          {severityChanged && finding.ai_triage && (
            <>
              <ArrowRightIcon className="text-faint" size={13} />
              <SeverityBadge severity={finding.ai_triage.suggested_severity} />
              <span className="text-xs text-faint">suggested by the model</span>
            </>
          )}
          <ConfidenceBadge confidence={finding.confidence} />
          <CategoryBadge category={finding.category} />
          {finding.is_false_positive && (
            <span className="badge badge--neutral">Dismissed — still in the scan</span>
          )}
        </div>

        <h2 className="stage-title">{finding.title}</h2>

        <div className="stage-badges">
          {filename ? (
            // The filename is the informative end of a path, so it never truncates:
            // the directory is what gives way when the column is narrow.
            <span className="stage-loc" title={`${directory ? `${directory}/` : ""}${filename}`}>
              {directory && <span className="stage-loc-dir">{directory}/</span>}
              <span className="stage-loc-file">
                {filename}
                {finding.line_start != null && (
                  <span className="stage-loc-line">:{finding.line_start}</span>
                )}
              </span>
            </span>
          ) : (
            <span className="text-xs text-faint">No file location reported by the scanner</span>
          )}
          {finding.original_severity && finding.original_severity !== finding.severity && (
            <span className="text-xs text-faint">
              Scanner originally reported{" "}
              <span className="capitalize text-muted">{finding.original_severity}</span>
            </span>
          )}
        </div>
      </header>

      {finding.snippet && (
        <section className="panel">
          <div className="panel-head">
            <h3 className="section-label">Evidence</h3>
          </div>
          <CodeSnippet snippet={finding.snippet} line={finding.line_start} />
        </section>
      )}

      {advisories ? (
        <section className="panel">
          <div className="panel-head">
            <h3 className="section-label">
              {advisories.length} advisor{advisories.length === 1 ? "y" : "ies"}
            </h3>
            <span className="text-xs text-faint">parsed from the scanner payload</span>
          </div>
          <AdvisoryList advisories={advisories} />
          <details className="mt-2">
            <summary className="cursor-pointer text-xs text-faint hover:text-muted">
              Raw scanner output
            </summary>
            <pre className="code-block scroll" style={{ maxHeight: "14rem" }}>
              {finding.description}
            </pre>
          </details>
        </section>
      ) : dependencyChain ? (
        <section className="panel">
          <div className="panel-head">
            <h3 className="section-label">Why it matters</h3>
          </div>
          <p className="detail-body" style={{ marginTop: 0 }}>
            {finding.raw_refs?.[0] ?? "This package"} is reached through{" "}
            {dependencyChain.map((pkg, i) => (
              <span key={pkg}>
                {i > 0 && ", "}
                <code className="inline-code">{pkg}</code>
              </span>
            ))}
            . The advisory is filed against{" "}
            {dependencyChain.length === 1 ? "that package" : "those packages"}, not against code in
            this repository — upgrading the direct dependency that pulls it in is the fix.
          </p>
        </section>
      ) : (
        finding.description && (
          <section className="panel">
            <div className="panel-head">
              <h3 className="section-label">Why it matters</h3>
            </div>
            {isSerializedBlob(finding.description) ? (
              <details open>
                <summary className="cursor-pointer text-xs text-faint hover:text-muted">
                  Scanner advisory data — not parsed into prose
                </summary>
                <pre className="code-block scroll" style={{ maxHeight: "14rem" }}>
                  {finding.description}
                </pre>
              </details>
            ) : (
              <p className="detail-body" style={{ marginTop: 0 }}>
                {finding.description}
              </p>
            )}
          </section>
        )
      )}

      {finding.remediation && (
        <section className="panel">
          <div className="panel-head">
            <h3 className="section-label">Remediation</h3>
          </div>
          <div className="callout callout--ok">
            <p className="callout-body" style={{ marginTop: 0 }}>
              {finding.remediation}
            </p>
          </div>
        </section>
      )}

      <AiTriagePanel finding={finding} />

      <section className="panel">
        <div className="panel-head">
          <h3 className="section-label">Provenance</h3>
        </div>
        <dl className="detail-grid" style={{ marginTop: 0 }}>
          <div>
            <dt>Scanner</dt>
            <dd>{finding.scanner || "—"}</dd>
          </div>
          <div>
            <dt>Rule</dt>
            <dd className="mono">{finding.rule_id || "—"}</dd>
          </div>
          <div>
            <dt>CWE</dt>
            <dd>{finding.cwe || "—"}</dd>
          </div>
          {finding.raw_refs && finding.raw_refs.length > 0 && (
            <div>
              <dt>Package</dt>
              <dd className="mono">{finding.raw_refs.join(", ")}</dd>
            </div>
          )}
          <div>
            <dt>Finding id</dt>
            <dd className="mono">{finding.id.slice(0, 8)}</dd>
          </div>
        </dl>
      </section>
    </article>
  );
}
