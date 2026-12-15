import { categoryLabel } from "@/lib/finding-display";

/**
 * Category is not severity. It deliberately renders in neutral ink: severity hues
 * are reserved for severity, so a "Secret" badge must never read as "critical".
 */
export function CategoryBadge({ category }: { category: string }) {
  return <span className="badge badge--neutral badge--outline">{categoryLabel(category)}</span>;
}
