import type { Confidence } from "@/lib/types";

const tone: Record<Confidence, string> = {
  confirmed: "badge--ok badge--outline",
  likely: "badge--warn badge--outline badge--dashed",
  needs_review: "badge--neutral badge--outline",
};

const label: Record<Confidence, string> = {
  confirmed: "Confirmed",
  likely: "Likely",
  needs_review: "Needs review",
};

export function ConfidenceBadge({ confidence }: { confidence: Confidence }) {
  return <span className={`badge ${tone[confidence]}`}>{label[confidence]}</span>;
}
