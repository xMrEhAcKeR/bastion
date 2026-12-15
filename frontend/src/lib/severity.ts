import type { Finding, Severity } from "./types";

export const SEVERITIES: Severity[] = ["critical", "high", "medium", "low", "info"];

export const SEVERITY_RANK: Record<Severity, number> = {
  critical: 0,
  high: 1,
  medium: 2,
  low: 3,
  info: 4,
};

export type SeverityCounts = Record<Severity, number>;

export function emptyCounts(): SeverityCounts {
  return { critical: 0, high: 0, medium: 0, low: 0, info: 0 };
}

/** Normalize the backend's `Record<string, number>` into a complete severity map. */
export function toCounts(raw: Record<string, number> | undefined): SeverityCounts {
  const counts = emptyCounts();
  for (const severity of SEVERITIES) {
    counts[severity] = raw?.[severity] ?? 0;
  }
  return counts;
}

export function countFindings(findings: Finding[]): SeverityCounts {
  const counts = emptyCounts();
  for (const finding of findings) {
    if (finding.is_false_positive) continue;
    counts[finding.severity] += 1;
  }
  return counts;
}

export function addCounts(a: SeverityCounts, b: SeverityCounts): SeverityCounts {
  const total = emptyCounts();
  for (const severity of SEVERITIES) {
    total[severity] = a[severity] + b[severity];
  }
  return total;
}

export function totalOf(counts: SeverityCounts | Record<string, number>): number {
  return Object.values(counts).reduce((sum, n) => sum + n, 0);
}

/** Highest severity present, for sorting "worst repo first". */
export function worstSeverity(counts: SeverityCounts): Severity | null {
  return SEVERITIES.find((severity) => counts[severity] > 0) ?? null;
}

/** Sort key that ranks by critical count, then high, and so on. */
export function severityWeight(counts: SeverityCounts): number {
  return SEVERITIES.reduce(
    (weight, severity, i) => weight + counts[severity] * 10 ** (SEVERITIES.length - i),
    0,
  );
}
