/** Scroll helpers that respect prefers-reduced-motion. */

export function prefersReducedMotion(): boolean {
  if (typeof window === "undefined") return false;
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

export function scrollIntoViewNearest(element: Element | null | undefined): void {
  if (!element) return;
  element.scrollIntoView({
    block: "nearest",
    behavior: prefersReducedMotion() ? "instant" : "smooth",
  });
}

export function scrollToTop(element: HTMLElement | null | undefined): void {
  if (!element) return;
  element.scrollTo({
    top: 0,
    behavior: prefersReducedMotion() ? "instant" : "smooth",
  });
}
