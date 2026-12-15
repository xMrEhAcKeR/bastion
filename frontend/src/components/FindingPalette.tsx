"use client";

import { useMemo, useRef, useState } from "react";
import type { Finding } from "@/lib/types";
import { findingState, formatRepoPath, sortFindings } from "@/lib/finding-display";
import { useModal } from "@/lib/modal";
import { SearchIcon } from "./ui/Icons";

const STATE_LABEL = {
  open: "open",
  decided: "decided",
  dismissed: "dismissed",
} as const;

/**
 * The toolbar search filters what is in front of you; this searches the whole scan —
 * every scope, including dismissed findings and anything the current filters exclude —
 * and jumps straight to the one you pick. Opened with ⌘K.
 */
export function FindingPalette({
  findings,
  activeId,
  inQueue,
  onPick,
  onClose,
}: {
  findings: Finding[];
  activeId: string | null;
  /** Ids currently listed in the open scope — the rest are reachable but flagged. */
  inQueue: Set<string>;
  onPick: (id: string) => void;
  onClose: () => void;
}) {
  const [query, setQuery] = useState("");
  const [cursor, setCursor] = useState(0);
  const sheetRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  useModal(true, onClose, sheetRef);

  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = q
      ? findings.filter(
          (f) =>
            f.title.toLowerCase().includes(q) ||
            f.file.toLowerCase().includes(q) ||
            f.rule_id.toLowerCase().includes(q) ||
            f.severity.includes(q) ||
            (f.raw_refs ?? []).some((r) => r.toLowerCase().includes(q)),
        )
      : findings;
    return sortFindings(list);
  }, [findings, query]);

  const clamped = Math.min(cursor, Math.max(results.length - 1, 0));

  function move(delta: number) {
    const next = Math.max(0, Math.min(clamped + delta, results.length - 1));
    setCursor(next);
    listRef.current
      ?.querySelectorAll<HTMLElement>("[data-palette-row]")
      [next]?.scrollIntoView({ block: "nearest" });
  }

  function onKeyDown(event: React.KeyboardEvent) {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      move(1);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      move(-1);
    } else if (event.key === "Enter") {
      event.preventDefault();
      const pick = results[clamped];
      if (pick) onPick(pick.id);
    }
  }

  return (
    <div className="palette-scrim" onMouseDown={onClose}>
      <div
        ref={sheetRef}
        className="palette"
        role="dialog"
        aria-modal="true"
        aria-label="Jump to a finding"
        onMouseDown={(e) => e.stopPropagation()}
        onKeyDown={onKeyDown}
      >
        <div className="palette-head">
          <SearchIcon size={15} />
          {/* No autoFocus: React applies it during the commit, before useModal's effect
              runs, so the hook would record the input itself as the element to restore
              focus to. useModal focuses the first control in the sheet instead. */}
          <input
            className="palette-input"
            type="text"
            value={query}
            placeholder="Search every finding by title, path, package, rule or severity…"
            aria-label="Search findings"
            aria-controls="palette-results"
            onChange={(e) => {
              setQuery(e.target.value);
              setCursor(0);
            }}
          />
          <span className="num text-xs text-faint">
            {results.length}/{findings.length}
          </span>
        </div>

        <div className="palette-list scroll" id="palette-results" ref={listRef}>
          {results.length === 0 ? (
            <p className="palette-empty">
              Nothing in this scan matches “{query.trim()}”. Try a package name, a path fragment or a
              rule id.
            </p>
          ) : (
            results.map((finding, i) => {
              const state = findingState(finding);
              const path = finding.file ? formatRepoPath(finding.file) : "";
              const location = path
                ? `${path}${finding.line_start != null ? `:${finding.line_start}` : ""}`
                : "no file";
              return (
                <button
                  key={finding.id}
                  type="button"
                  data-palette-row
                  className={`palette-row ${i === clamped ? "is-active" : ""} ${
                    state === "dismissed" ? "is-dismissed" : ""
                  }`}
                  onMouseEnter={() => setCursor(i)}
                  onClick={() => onPick(finding.id)}
                >
                  <span className={`dot dot--${finding.severity}`} aria-hidden />
                  <span className="palette-title">{finding.title}</span>
                  <span className="palette-path" title={location}>
                    {location}
                  </span>
                  <span className="palette-state">
                    {finding.id === activeId && "open · "}
                    {STATE_LABEL[state]}
                    {!inQueue.has(finding.id) && " · another scope"}
                  </span>
                </button>
              );
            })
          )}
        </div>

        <div className="palette-foot">
          <span>
            <span className="kbd">↑</span> <span className="kbd">↓</span> move
          </span>
          <span>
            <span className="kbd">↵</span> jump to it
          </span>
          <span>
            <span className="kbd">esc</span> close
          </span>
          <span style={{ marginLeft: "auto" }}>
            Every scope is searched, including dismissed findings — picking one opens it and
            switches to the scope that holds it.
          </span>
        </div>
      </div>
    </div>
  );
}
