import type { AiVerdict, Finding } from "./types";

export type AiFilter = "all" | "ai_pending" | "ai_suggested" | "ai_dismiss";

export interface AiReviewStats {
  pending: number;
  needsVerdict: number;
  accepted: number;
  rejected: number;
  dismissSuggested: number;
  reviewed: number;
}

export function getAiReviewStats(findings: Finding[]): AiReviewStats {
  const active = findings.filter((f) => !f.is_false_positive);
  const withTriage = active.filter((f) => f.ai_triage);
  return {
    pending: active.filter((f) => !f.ai_triage).length,
    needsVerdict: active.filter((f) => f.ai_triage && f.ai_verdict_accepted == null).length,
    accepted: active.filter((f) => f.ai_verdict_accepted === true).length,
    rejected: active.filter((f) => f.ai_verdict_accepted === false).length,
    dismissSuggested: active.filter((f) => f.ai_triage?.verdict === "dismiss").length,
    reviewed: withTriage.length,
  };
}

export function matchesAiFilter(finding: Finding, filter: AiFilter): boolean {
  if (filter === "all") return true;
  if (finding.is_false_positive) return false;
  if (filter === "ai_pending") return !finding.ai_triage;
  if (filter === "ai_suggested") return !!finding.ai_triage && finding.ai_verdict_accepted == null;
  if (filter === "ai_dismiss") return finding.ai_triage?.verdict === "dismiss";
  return true;
}

export function verdictLabel(verdict: AiVerdict, accepted?: boolean | null): string {
  if (accepted === true) return "Accepted";
  if (accepted === false) return "Rejected";
  if (verdict === "keep") return "Keep finding";
  if (verdict === "dismiss") return "Suggest dismiss";
  return "Needs review";
}

export function hasSeverityChange(finding: Finding): boolean {
  const triage = finding.ai_triage;
  if (!triage) return false;
  const baseline = finding.original_severity ?? finding.severity;
  return triage.suggested_severity !== baseline;
}

/**
 * A finding counts as decided once the reviewer has acted on it — accepting or
 * rejecting the model, or dismissing it outright. Session progress, not scan progress.
 */
export function decidedCount(findings: Finding[]): number {
  return findings.filter((f) => f.is_false_positive || f.ai_verdict_accepted != null).length;
}
