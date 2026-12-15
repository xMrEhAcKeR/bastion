import type { Finding } from "@/lib/types";
import { hasSeverityChange, verdictLabel } from "@/lib/ai-utils";
import { formatRelativeTime } from "@/lib/format";
import { SeverityBadge } from "./SeverityBadge";
import { ArrowRightIcon, SparkIcon } from "./ui/Icons";

/**
 * Explains the model's suggestion. It deliberately carries no buttons: the decision
 * itself belongs to the pinned decision bar, so there is exactly one place to decide.
 */
export function AiTriagePanel({ finding }: { finding: Finding }) {
  const triage = finding.ai_triage;

  if (!triage) {
    return (
      <div className="ai-card is-resolved">
        <div className="ai-label">
          <SparkIcon size={12} />
          Local AI review
        </div>
        <p className="ai-note">
          The model has not reviewed this finding, so it carries scanner severity only. The banner
          above the list runs the review for everything still pending.
        </p>
      </div>
    );
  }

  const resolved = finding.ai_verdict_accepted != null;
  const confidencePct = Math.round(triage.confidence * 100);
  const baseline = finding.original_severity ?? finding.severity;
  const severityChanged = hasSeverityChange(finding);

  return (
    <div className={`ai-card ${resolved ? "is-resolved" : ""}`}>
      <div className="ai-card-head">
        <div className="ai-label">
          <SparkIcon size={12} />
          Local AI review
        </div>
        <span
          className={`badge ${
            resolved
              ? finding.ai_verdict_accepted
                ? "badge--ok"
                : "badge--neutral"
              : "badge--accent"
          }`}
        >
          {verdictLabel(triage.verdict, finding.ai_verdict_accepted)}
        </span>
      </div>

      <p className="ai-note" style={{ marginTop: "0.375rem" }}>
        A suggestion, not a verdict. Nothing below is applied until you decide.
      </p>

      <blockquote className="ai-reasoning">{triage.reasoning}</blockquote>

      <div className="ai-meter">
        <span>Self-reported confidence</span>
        <span
          className="meter"
          role="meter"
          aria-valuenow={confidencePct}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-label="Model self-reported confidence"
        >
          <span className="meter-fill" style={{ width: `${confidencePct}%` }} />
        </span>
        <span className="num">{confidencePct}%</span>
      </div>

      {(severityChanged || triage.verdict === "dismiss") && (
        <div className="ai-verdict-row">
          <SeverityBadge severity={baseline} />
          <ArrowRightIcon size={12} className="text-faint" />
          {severityChanged ? (
            <SeverityBadge severity={triage.suggested_severity} />
          ) : (
            <span>likely a false positive</span>
          )}
        </div>
      )}

      <p className="ai-note">
        {resolved
          ? finding.ai_verdict_accepted
            ? "You accepted this suggestion — exports reflect it."
            : "You rejected this suggestion — the scanner's original severity stands."
          : triage.verdict === "dismiss"
            ? "Accepting dismisses this finding; it stays reachable under the Dismissed filter."
            : severityChanged
              ? "Accepting applies the suggested severity."
              : "Accepting records your agreement; severity is unchanged."}{" "}
        Exports only reflect decisions you confirm.
      </p>

      <p className="ai-note">
        Model {triage.model} · reviewed {formatRelativeTime(triage.triaged_at)}
      </p>
    </div>
  );
}
