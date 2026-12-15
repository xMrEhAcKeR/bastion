"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useModal } from "@/lib/modal";

const SHORTCUTS = [
  { keys: ["j", "→", "s"], action: "Next finding — s skips without deciding" },
  { keys: ["k", "←"], action: "Previous finding" },
  { keys: ["a"], action: "Accept the model's suggestion and advance" },
  { keys: ["r"], action: "Reject the model's suggestion and advance" },
  { keys: ["f"], action: "Dismiss as a false positive (or reopen) and advance" },
  { keys: ["u", "z"], action: "Undo the last decision — back to not yet decided" },
  { keys: ["/"], action: "Open the queue filter" },
  { keys: ["⌘K"], action: "Search every finding, including dismissed" },
  { keys: ["?"], action: "Toggle this help" },
  { keys: ["esc"], action: "Close an overlay" },
];

export function KeyboardHelp() {
  const [open, setOpen] = useState(false);
  const sheetRef = useRef<HTMLDivElement>(null);
  const close = useCallback(() => setOpen(false), []);

  useModal(open, close, sheetRef);

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      const target = event.target as HTMLElement | null;
      if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA")) return;
      if (event.key === "?") {
        event.preventDefault();
        setOpen((v) => !v);
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <>
      <button
        type="button"
        className="chip-button"
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen(true)}
      >
        <span className="kbd">?</span> Keys
      </button>

      {open && (
        <div className="kbd-overlay" onMouseDown={close}>
          <div
            ref={sheetRef}
            className="kbd-sheet"
            role="dialog"
            aria-modal="true"
            aria-label="Keyboard shortcuts"
            onMouseDown={(e) => e.stopPropagation()}
          >
            <div className="card-head">
              <div>
                <h2 className="card-title">Keyboard shortcuts</h2>
                <p className="card-sub">One key decides and moves you on; u takes it back to undecided.</p>
              </div>
              <button type="button" className="btn btn--sm btn--ghost" onClick={close}>
                Esc
              </button>
            </div>
            {SHORTCUTS.map((s) => (
              <div key={s.action} className="kbd-row">
                <span>{s.action}</span>
                <span className="flex gap-1">
                  {s.keys.map((k) => (
                    <span key={k} className="kbd">
                      {k}
                    </span>
                  ))}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </>
  );
}
