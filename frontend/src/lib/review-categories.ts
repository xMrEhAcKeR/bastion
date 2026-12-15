import type { Finding } from "./types";

export type ReviewLane = "secrets" | "sast" | "sca";

export const REVIEW_LANES: { id: ReviewLane; label: string; desc: string }[] = [
  { id: "secrets", label: "Secrets", desc: "Hardcoded credentials" },
  { id: "sast", label: "SAST", desc: "Code security patterns" },
  { id: "sca", label: "Dependencies", desc: "Known CVEs in packages" },
];

export function laneForCategory(category: string): ReviewLane {
  if (category === "secret") return "secrets";
  if (category === "dependency") return "sca";
  return "sast";
}

export function findingsInLane(findings: Finding[], lane: ReviewLane): Finding[] {
  return findings.filter(
    (f) => !f.is_false_positive && laneForCategory(f.category) === lane,
  );
}

export function countByLane(findings: Finding[]): Record<ReviewLane, number> {
  const counts: Record<ReviewLane, number> = { secrets: 0, sast: 0, sca: 0 };
  for (const f of findings) {
    if (f.is_false_positive) continue;
    counts[laneForCategory(f.category)] += 1;
  }
  return counts;
}
