import type { Finding, Severity } from "./types";
import { findingState, formatRepoPath, sortFindings } from "./finding-display";
import { laneForCategory, REVIEW_LANES, type ReviewLane } from "./review-categories";

/**
 * Focus mode shows one finding at a time, so the filter is the only thing that decides
 * what "next" means. It lives above the stage — in the context bar — because changing it
 * changes what the filmstrip represents and what every count on the screen counts.
 */

export type QueueId = "review" | "verdict" | "decided" | "dismissed" | "all";
export type LaneId = ReviewLane | "all";

export interface QueueFilter {
  queue: QueueId;
  lane: LaneId;
  severity: Severity | "all";
  query: string;
}

export const DEFAULT_FILTER: QueueFilter = {
  queue: "review",
  lane: "all",
  severity: "all",
  query: "",
};

export const QUEUE_IDS: QueueId[] = ["review", "verdict", "decided", "dismissed", "all"];

export const QUEUE_LABEL: Record<QueueId, string> = {
  review: "Needs review",
  verdict: "Needs verdict",
  decided: "Decided",
  dismissed: "Dismissed",
  all: "All findings",
};

export const QUEUE_DESC: Record<QueueId, string> = {
  review: "No decision recorded yet",
  verdict: "Open, with a model suggestion waiting",
  decided: "You accepted or rejected the suggestion",
  dismissed: "You ruled it a false positive — never deleted",
  all: "Every finding in this scan",
};

/** A finding leaves the working queue once the reviewer has recorded a decision on it. */
export function inQueue(finding: Finding, queue: QueueId): boolean {
  const state = findingState(finding);
  if (queue === "all") return true;
  if (queue === "dismissed") return state === "dismissed";
  if (queue === "decided") return state === "decided";
  if (queue === "verdict") return state === "open" && Boolean(finding.ai_triage);
  return state === "open";
}

export function queueCounts(findings: Finding[]): Record<QueueId, number> {
  const counts: Record<QueueId, number> = {
    review: 0,
    verdict: 0,
    decided: 0,
    dismissed: 0,
    all: findings.length,
  };
  for (const finding of findings) {
    for (const id of QUEUE_IDS) {
      if (id !== "all" && inQueue(finding, id)) counts[id] += 1;
    }
  }
  return counts;
}

/** Everything in the chosen queue, before the secondary category/severity/text filters. */
export function inQueueOnly(findings: Finding[], filter: QueueFilter): Finding[] {
  return findings.filter((f) => inQueue(f, filter.queue));
}

export function applyFilter(findings: Finding[], filter: QueueFilter): Finding[] {
  let list = inQueueOnly(findings, filter);
  if (filter.lane !== "all") list = list.filter((f) => laneForCategory(f.category) === filter.lane);
  if (filter.severity !== "all") list = list.filter((f) => f.severity === filter.severity);
  const q = filter.query.trim().toLowerCase();
  if (q) {
    list = list.filter(
      (f) =>
        f.title.toLowerCase().includes(q) ||
        formatRepoPath(f.file).toLowerCase().includes(q) ||
        f.rule_id.toLowerCase().includes(q),
    );
  }
  return sortFindings(list);
}

/** True when anything narrower than "the whole queue" is in force. */
export function hasNarrowing(filter: QueueFilter): boolean {
  return filter.lane !== "all" || filter.severity !== "all" || filter.query.trim() !== "";
}

export function isDefault(filter: QueueFilter): boolean {
  return filter.queue === DEFAULT_FILTER.queue && !hasNarrowing(filter);
}

export interface FilterToken {
  id: string;
  label: string;
  next: Partial<QueueFilter>;
}

/** The narrowing filters, as removable tokens rendered next to the queue name. */
export function narrowingTokens(filter: QueueFilter): FilterToken[] {
  const tokens: FilterToken[] = [];
  if (filter.lane !== "all") {
    tokens.push({
      id: "lane",
      label: REVIEW_LANES.find((l) => l.id === filter.lane)?.label ?? filter.lane,
      next: { lane: "all" },
    });
  }
  if (filter.severity !== "all") {
    tokens.push({ id: "severity", label: filter.severity, next: { severity: "all" } });
  }
  const q = filter.query.trim();
  if (q) tokens.push({ id: "query", label: `“${q}”`, next: { query: "" } });
  return tokens;
}

/** The queue that actually holds a given finding — where a palette jump has to land. */
export function queueHolding(finding: Finding): QueueId {
  const state = findingState(finding);
  if (state === "dismissed") return "dismissed";
  if (state === "decided") return "decided";
  return "review";
}
