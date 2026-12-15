"use client";

import { useEffect, useRef } from "react";

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * Overlay plumbing shared by the palette and the shortcut sheet: Escape closes, Tab
 * cycles inside the dialog, and focus returns to whatever opened it. An overlay that
 * drops focus back to the top of the document strands a keyboard-first reviewer
 * several tab stops from the control they were using.
 */
export function useModal(
  open: boolean,
  onClose: () => void,
  containerRef: React.RefObject<HTMLElement | null>,
) {
  const restoreTo = useRef<HTMLElement | null>(null);

  /**
   * The close callback is almost always an inline arrow, so a new identity arrives on
   * every parent render. Keeping it in a ref stops the trap being torn down and rebuilt
   * mid-session.
   */
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    if (!open) return;

    // Capture once per opening. React's StrictMode runs this effect twice in
    // development, and a second capture would record the dialog's own input as the
    // element to return focus to — the bug this guard exists to prevent.
    const container = containerRef.current;
    if (!restoreTo.current) {
      const candidate = document.activeElement as HTMLElement | null;
      if (candidate && candidate !== document.body && !container?.contains(candidate)) {
        restoreTo.current = candidate;
      }
    }

    const first = container?.querySelector<HTMLElement>(FOCUSABLE);
    (first ?? container)?.focus();

    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        onCloseRef.current();
        return;
      }
      if (event.key !== "Tab") return;

      const node = containerRef.current;
      if (!node) return;
      const items = [...node.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(
        (el) => el.offsetParent !== null || el === document.activeElement,
      );
      if (items.length === 0) return;

      const firstItem = items[0];
      const lastItem = items[items.length - 1];
      if (event.shiftKey && document.activeElement === firstItem) {
        event.preventDefault();
        lastItem.focus();
      } else if (!event.shiftKey && document.activeElement === lastItem) {
        event.preventDefault();
        firstItem.focus();
      }
    }

    document.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("keydown", onKey, true);
      const node = restoreTo.current;
      if (!node) return;
      // Passive cleanups run after the mutation phase, so by now a real close has
      // already removed the dialog from the document. If it is still connected the
      // overlay is not actually going away (a StrictMode effect re-run), and taking
      // focus back would pull it out of an open dialog. Restore synchronously:
      // requestAnimationFrame does not fire in a backgrounded tab, and a keyboard
      // user must never be left on <body>.
      if (container?.isConnected) return;
      restoreTo.current = null;
      if (node.isConnected) node.focus();
    };
  }, [open, containerRef]);
}
