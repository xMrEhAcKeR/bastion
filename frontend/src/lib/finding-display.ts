import type { Finding } from "./types";

export function formatRepoPath(file: string): string {
  if (!file) return "";
  let path = file.replace(/\\/g, "/").replace(/^\.\//, "");

  // Legacy rows may still store absolute clone paths
  const cloneIdx = path.indexOf("/data/clones/");
  if (cloneIdx !== -1) {
    const afterClone = path.slice(cloneIdx + "/data/clones/".length);
    const slash = afterClone.indexOf("/");
    if (slash !== -1) path = afterClone.slice(slash + 1);
  }

  return path;
}

export function splitFilePath(file: string): { directory: string; filename: string } {
  const normalized = formatRepoPath(file);
  const idx = normalized.lastIndexOf("/");
  if (idx === -1) return { directory: "", filename: normalized };
  return {
    directory: normalized.slice(0, idx),
    filename: normalized.slice(idx + 1),
  };
}

export const CATEGORY_LABELS: Record<string, string> = {
  secret: "Secret",
  vulnerability: "Vulnerability",
  dependency: "Dependency",
  misconfiguration: "Misconfiguration",
};

export function categoryLabel(category: string): string {
  return CATEGORY_LABELS[category] ?? category.replace(/_/g, " ");
}

export function previewSnippet(snippet: string, maxLength = 88): string {
  const oneLine = snippet.replace(/\s+/g, " ").trim();
  if (oneLine.length <= maxLength) return oneLine;
  return `${oneLine.slice(0, maxLength)}…`;
}

export function findingSortRank(finding: Finding): number {
  const severityRank: Record<string, number> = {
    critical: 0,
    high: 1,
    medium: 2,
    low: 3,
    info: 4,
  };
  return severityRank[finding.severity] ?? 5;
}

export function sortFindings(findings: Finding[]): Finding[] {
  return [...findings].sort((a, b) => {
    const rank = findingSortRank(a) - findingSortRank(b);
    if (rank !== 0) return rank;
    return a.title.localeCompare(b.title);
  });
}

/**
 * Some scanners (npm audit) put a serialized Python object in `description`.
 * A leading bracket is proof at any length — the old 60-character floor let short
 * reprs like `['cacache']` through and they rendered as prose.
 */
export function isSerializedBlob(text: string): boolean {
  const t = text.trim();
  if (/^[[{(]/.test(t)) return true;
  if (t.length < 60) return false;
  return t.includes("':") && t.includes("',");
}

export type FindingState = "open" | "decided" | "dismissed";

/**
 * "open" still needs a decision, "decided" carries a verdict the reviewer recorded,
 * "dismissed" was ruled a false positive. Nothing is ever deleted, so every state
 * stays reachable from a scope in the console rail.
 */
export function findingState(finding: Finding): FindingState {
  if (finding.is_false_positive) return "dismissed";
  if (finding.ai_verdict_accepted != null) return "decided";
  return "open";
}
