"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Finding, ScanDetail, ScannerRunResult, Severity } from "@/lib/types";
import { exportUrl, markFalsePositive, submitAiVerdict } from "@/lib/api";
import { getAiReviewStats } from "@/lib/ai-utils";
import { formatRepoPath, sortFindings } from "@/lib/finding-display";
import { scanToMarkdown } from "@/lib/export-markdown";
import { SEVERITIES } from "@/lib/severity";
import { REVIEW_LANES, laneForCategory } from "@/lib/review-categories";
import {
  DEFAULT_FILTER,
  QUEUE_IDS,
  QUEUE_LABEL,
  applyFilter,
  hasNarrowing,
  inQueueOnly,
  queueCounts,
  queueHolding,
  type LaneId,
  type QueueFilter,
} from "@/lib/queue";
import { scrollToTop } from "@/lib/scroll";
import { AiRunBanner } from "./AiRunBanner";
import { DecisionDock } from "./DecisionDock";
import { EmptyScanResult } from "./EmptyScanResult";
import { FindingStage } from "./FindingStage";
import { FindingPalette } from "./FindingPalette";
import { KeyboardHelp } from "./KeyboardHelp";
import { QueueRow } from "./QueueRow";
import { CommandIcon, XIcon } from "./ui/Icons";

type Kind = "accept" | "reject" | "dismiss";

const UNDO_MS = 9000;
const NO_IDS: Set<string> = new Set();

/**
 * The review console: scopes on the left, the queue in the middle, the finding being
 * read on the right. The rail is navigation — every state a finding can be in is a scope
 * you can open again, so no decision ever puts a finding out of reach.
 */
export function ReviewConsole({
  scan,
  onUpdate,
  filter,
  onFilterChange,
}: {
  scan: ScanDetail;
  onUpdate: () => void;
  filter: QueueFilter;
  onFilterChange: (next: QueueFilter) => void;
}) {
  const [selection, setSelection] = useState<{ id: string | null; index: number }>({
    id: null,
    index: 0,
  });
  const [checked, setChecked] = useState<Set<string>>(NO_IDS);
  const [undo, setUndo] = useState<{ label: string; revert: () => Promise<void> } | null>(null);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [grouped, setGrouped] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const readingRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  const findings = scan.findings;
  const aiStats = useMemo(() => getAiReviewStats(findings), [findings]);
  const counts = useMemo(() => queueCounts(findings), [findings]);
  const scoped = useMemo(() => inQueueOnly(findings, filter), [findings, filter]);

  const filterSig = `${filter.queue}|${filter.lane}|${filter.severity}|${filter.query.trim()}`;

  /** A finding you just decided keeps its row until the scope itself changes. */
  const [pinned, setPinned] = useState<{ sig: string; ids: Set<string> }>({
    sig: filterSig,
    ids: NO_IDS,
  });
  const heldOver = pinned.sig === filterSig ? pinned.ids : NO_IDS;

  const queue = useMemo(() => {
    const matched = applyFilter(findings, filter);
    if (heldOver.size === 0) return matched;
    const present = new Set(matched.map((f) => f.id));
    const kept = findings.filter((f) => !present.has(f.id) && heldOver.has(f.id));
    return kept.length > 0 ? sortFindings([...matched, ...kept]) : matched;
  }, [findings, filter, heldOver]);

  const laneCounts = useMemo(() => {
    const map: Record<LaneId, number> = { all: scoped.length, secrets: 0, sast: 0, sca: 0 };
    for (const f of scoped) map[laneForCategory(f.category)] += 1;
    return map;
  }, [scoped]);

  const severityCounts = useMemo(
    () =>
      SEVERITIES.map((s) => ({ id: s, n: scoped.filter((f) => f.severity === s).length })).filter(
        (s) => s.n > 0,
      ),
    [scoped],
  );

  const groups = useMemo(() => {
    if (!grouped) return null;
    const byFile = new Map<string, Finding[]>();
    for (const f of queue) {
      const key = f.file ? formatRepoPath(f.file) : "(no file)";
      const bucket = byFile.get(key);
      if (bucket) bucket.push(f);
      else byFile.set(key, [f]);
    }
    return [...byFile.entries()].sort((a, b) => b[1].length - a[1].length);
  }, [grouped, queue]);

  /** Selection survives its own decision: by id, else whatever now holds the position. */
  const active = useMemo(() => {
    if (queue.length === 0) return null;
    const found = queue.findIndex((f) => f.id === selection.id);
    if (found >= 0) return queue[found];
    return queue[Math.min(selection.index, queue.length - 1)];
  }, [queue, selection]);

  const activeIndex = active ? queue.findIndex((f) => f.id === active.id) : -1;
  const activeId = active?.id ?? null;

  useEffect(() => {
    if (!activeId) return;
    scrollToTop(readingRef.current);
    document.getElementById(`finding-${activeId}`)?.scrollIntoView({ block: "nearest" });
  }, [activeId]);

  useEffect(() => {
    if (!undo) return;
    const timer = setTimeout(() => setUndo(null), UNDO_MS);
    return () => clearTimeout(timer);
  }, [undo]);

  const set = useCallback(
    (patch: Partial<QueueFilter>) => onFilterChange({ ...filter, ...patch }),
    [filter, onFilterChange],
  );

  const step = useCallback(
    (delta: number) => {
      if (queue.length === 0 || activeIndex < 0) return;
      const next = Math.max(0, Math.min(activeIndex + delta, queue.length - 1));
      setSelection({ id: queue[next].id, index: next });
    },
    [queue, activeIndex],
  );

  /** One write path for every decision, keyboard or button, single or bulk. */
  const applyTo = useCallback(
    async (items: Finding[], kind: Kind) => {
      if (items.length === 0) return;

      if (kind !== "dismiss") {
        const missing = items.filter((f) => !f.ai_triage);
        if (missing.length === items.length) {
          setNote(
            "Accept and reject apply to a model suggestion, and there is none here yet. Run the AI review from the banner above, or press f to dismiss it as a false positive.",
          );
          return;
        }
      }

      const anchor = queue.findIndex((f) => f.id === items[0].id);
      const successor = anchor >= 0 ? queue[anchor + items.length] : undefined;

      setNote(null);
      setBusy(true);
      const reverts: Array<() => Promise<void>> = [];
      try {
        for (const finding of items) {
          if (kind === "dismiss") {
            const prev = finding.is_false_positive;
            await markFalsePositive(finding.id, !prev);
            reverts.push(() => markFalsePositive(finding.id, prev));
          } else {
            if (!finding.ai_triage) continue;
            const prev = finding.ai_verdict_accepted ?? null;
            await submitAiVerdict(finding.id, kind === "accept");
            reverts.push(() => submitAiVerdict(finding.id, prev));
          }
        }
      } catch (err) {
        setNote(
          `${err instanceof Error ? err.message : "Could not save that decision"} — some findings may be unchanged.`,
        );
        setBusy(false);
        onUpdate();
        return;
      }
      setBusy(false);

      const verb =
        kind === "dismiss"
          ? items[0].is_false_positive
            ? "Reopened"
            : "Dismissed"
          : kind === "accept"
            ? "Accepted"
            : "Rejected";
      const what =
        items.length === 1
          ? `“${items[0].title.slice(0, 44)}${items[0].title.length > 44 ? "…" : ""}”`
          : `${items.length} findings`;

      setUndo({
        label: `${verb} ${what}`,
        revert: async () => {
          for (const revert of reverts) await revert();
        },
      });
      setPinned((prev) => {
        const ids = new Set(prev.sig === filterSig ? prev.ids : NO_IDS);
        for (const f of items) ids.add(f.id);
        return { sig: filterSig, ids };
      });
      setChecked(NO_IDS);
      if (items.length === 1) {
        setSelection(
          successor
            ? { id: successor.id, index: anchor + 1 }
            : { id: items[0].id, index: Math.max(anchor, 0) },
        );
      }
      onUpdate();
    },
    [queue, filterSig, onUpdate],
  );

  const runUndo = useCallback(async () => {
    if (!undo) return;
    setBusy(true);
    try {
      await undo.revert();
      setUndo(null);
      setNote(null);
    } catch (err) {
      setNote(err instanceof Error ? err.message : "Could not undo that decision");
    } finally {
      setBusy(false);
      onUpdate();
    }
  }, [undo, onUpdate]);

  const jumpTo = useCallback(
    (id: string) => {
      const target = findings.find((f) => f.id === id);
      if (target && !queue.some((f) => f.id === id)) {
        onFilterChange({ ...DEFAULT_FILTER, queue: queueHolding(target) });
      }
      setSelection({ id, index: 0 });
      setPaletteOpen(false);
    },
    [findings, queue, onFilterChange],
  );

  const toggleCheck = useCallback((id: string) => {
    setChecked((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  useEffect(() => {
    async function onKey(event: KeyboardEvent) {
      const target = event.target as HTMLElement | null;
      const typing =
        target &&
        (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable);

      if ((event.key === "k" || event.key === "K") && (event.metaKey || event.ctrlKey)) {
        event.preventDefault();
        setPaletteOpen(true);
        return;
      }
      if (paletteOpen) return;
      if (event.key === "/" && !typing) {
        event.preventDefault();
        searchRef.current?.focus();
        return;
      }
      if (event.key === "Escape" && typing) {
        (target as HTMLElement).blur();
        return;
      }
      if (typing || event.metaKey || event.ctrlKey || event.altKey) return;

      if (event.key === "j" || event.key === "ArrowDown") {
        event.preventDefault();
        step(1);
        return;
      }
      if (event.key === "k" || event.key === "ArrowUp") {
        event.preventDefault();
        step(-1);
        return;
      }
      if (event.key === "u" || event.key === "z") {
        event.preventDefault();
        await runUndo();
        return;
      }

      const current = active;
      if (!current) return;

      if (event.key === "f") {
        event.preventDefault();
        await applyTo([current], "dismiss");
        return;
      }
      if (event.key === "a" || event.key === "r") {
        event.preventDefault();
        await applyTo([current], event.key === "a" ? "accept" : "reject");
      }
    }

    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [active, paletteOpen, step, applyTo, runUndo]);

  if (findings.length === 0) {
    return (
      <div className="view view--narrow">
        <EmptyScanResult scannerResults={scan.scanner_results} />
      </div>
    );
  }

  const checkedItems = queue.filter((f) => checked.has(f.id));
  const narrowed = hasNarrowing(filter);

  return (
    <>
      <AiRunBanner
        scanId={scan.id}
        stats={aiStats}
        run={scan.ai_triage_run}
        onUpdate={onUpdate}
        onReviewQueue={() => onFilterChange({ ...DEFAULT_FILTER, queue: "verdict" })}
      />

      <CoverageStrip results={scan.scanner_results ?? []} />

      <div className="console">
        <aside className="scopes scroll" aria-label="Scopes">
          <ScopeGroup label="Findings">
            {QUEUE_IDS.map((id) => (
              <ScopeItem
                key={id}
                label={QUEUE_LABEL[id]}
                count={counts[id]}
                active={filter.queue === id}
                onClick={() => {
                  onFilterChange({ ...DEFAULT_FILTER, queue: id });
                  setSelection({ id: null, index: 0 });
                }}
              />
            ))}
          </ScopeGroup>

          <ScopeGroup label="Category">
            {(["all", ...REVIEW_LANES.map((l) => l.id)] as LaneId[]).map((id) => (
              <ScopeItem
                key={id}
                label={id === "all" ? "Everything" : (REVIEW_LANES.find((l) => l.id === id)?.label ?? id)}
                count={laneCounts[id]}
                active={filter.lane === id}
                onClick={() => set({ lane: id })}
              />
            ))}
          </ScopeGroup>

          <ScopeGroup label="Severity">
            <ScopeItem
              label="Any"
              count={scoped.length}
              active={filter.severity === "all"}
              onClick={() => set({ severity: "all" })}
            />
            {severityCounts.map((s) => (
              <ScopeItem
                key={s.id}
                label={s.id}
                count={s.n}
                dot={s.id}
                active={filter.severity === s.id}
                onClick={() => set({ severity: filter.severity === s.id ? "all" : s.id })}
              />
            ))}
          </ScopeGroup>

          <p className="scopes-note">
            Dismissing hides a finding from this list; it is never deleted. Open{" "}
            <strong>Dismissed</strong> to bring it back. Exports carry the scanner data plus the
            decisions you confirmed.
          </p>
        </aside>

        <div className="qcol">
          <div className={`console-toolbar ${checkedItems.length > 0 ? "is-bulk" : ""}`}>
            {checkedItems.length > 0 ? (
              <>
                <span className="num">{checkedItems.length} selected</span>
                <button
                  type="button"
                  className="btn btn--sm"
                  disabled={busy}
                  onClick={() => void applyTo(checkedItems, "accept")}
                >
                  Accept suggestions
                </button>
                <button
                  type="button"
                  className="btn btn--sm"
                  disabled={busy}
                  onClick={() => void applyTo(checkedItems, "dismiss")}
                >
                  Dismiss as false positive
                </button>
                <button
                  type="button"
                  className="btn btn--sm btn--ghost"
                  onClick={() => setChecked(NO_IDS)}
                >
                  Clear
                </button>
              </>
            ) : (
              <>
                <input
                  ref={searchRef}
                  type="search"
                  className="input console-search"
                  placeholder="Filter this scope by title, path or rule…  /"
                  aria-label="Filter this scope"
                  value={filter.query}
                  onChange={(e) => set({ query: e.target.value })}
                />
                <span className="toolbar-count num">
                  {queue.length} {queue.length === 1 ? "finding" : "findings"} ·{" "}
                  {QUEUE_LABEL[filter.queue]}
                  {narrowed && " · filtered"}
                </span>
                <div className="toolbar-right">
                  <button
                    type="button"
                    className={`chip-button ${grouped ? "is-narrowed" : ""}`}
                    aria-pressed={grouped}
                    onClick={() => setGrouped((v) => !v)}
                  >
                    Group by file
                  </button>
                  <button type="button" className="chip-button" onClick={() => setPaletteOpen(true)}>
                    <CommandIcon size={13} />
                    Search all {findings.length}
                    <span className="kbd">⌘K</span>
                  </button>
                  <KeyboardHelp />
                  <ExportMenu scan={scan} />
                </div>
              </>
            )}
          </div>

          <div className="qlist scroll" role="grid" aria-label="Findings in this scope">
            {queue.length === 0 ? (
              <ScopeEmpty
                queue={filter.queue}
                narrowed={narrowed}
                onClearNarrowing={() => set({ lane: "all", severity: "all", query: "" })}
                onOpenPalette={() => setPaletteOpen(true)}
              />
            ) : groups ? (
              groups.map(([file, items]) => (
                <div key={file} role="rowgroup">
                  <div className="qgroup-head">
                    <span className="truncate">{file}</span>
                    <span className="num">{items.length}</span>
                  </div>
                  {items.map((f) => (
                    <QueueRow
                      key={f.id}
                      finding={f}
                      selected={activeId === f.id}
                      checked={checked.has(f.id)}
                      onSelect={() => setSelection({ id: f.id, index: queue.indexOf(f) })}
                      onToggleCheck={() => toggleCheck(f.id)}
                      showPath={false}
                    />
                  ))}
                </div>
              ))
            ) : (
              <div role="rowgroup">
                {queue.map((f, i) => (
                  <QueueRow
                    key={f.id}
                    finding={f}
                    selected={activeId === f.id}
                    checked={checked.has(f.id)}
                    onSelect={() => setSelection({ id: f.id, index: i })}
                    onToggleCheck={() => toggleCheck(f.id)}
                  />
                ))}
              </div>
            )}
          </div>
        </div>

        <div className="reading" ref={readingRef}>
          {active ? (
            <>
              <div className="reading-body scroll">
                <div className="reading-position num">
                  {activeIndex + 1} of {queue.length}
                </div>
                <FindingStage finding={active} />
              </div>
              <DecisionDock
                finding={active}
                onAccept={() => applyTo([active], "accept")}
                onReject={() => applyTo([active], "reject")}
                onToggleFalsePositive={() => applyTo([active], "dismiss")}
                onSkip={() => step(1)}
                onUndo={runUndo}
                canUndo={undo != null && !busy}
                note={note}
              />
            </>
          ) : (
            <p className="empty-body reading-empty">Select a finding to read it.</p>
          )}
        </div>
      </div>

      {undo && (
        <div className="toast" role="status">
          <span>{undo.label}</span>
          <button type="button" className="btn btn--sm" disabled={busy} onClick={() => void runUndo()}>
            Undo <span className="kbd">u</span>
          </button>
          <button
            type="button"
            className="btn btn--sm btn--ghost"
            aria-label="Dismiss this message"
            onClick={() => setUndo(null)}
          >
            <XIcon size={12} />
          </button>
        </div>
      )}

      {paletteOpen && (
        <FindingPalette
          findings={findings}
          activeId={activeId}
          inQueue={new Set(queue.map((f) => f.id))}
          onPick={jumpTo}
          onClose={() => setPaletteOpen(false)}
        />
      )}
    </>
  );
}

function ScopeGroup({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="scope-group">
      <p className="section-label scope-label">{label}</p>
      {children}
    </div>
  );
}

function ScopeItem({
  label,
  count,
  active,
  dot,
  onClick,
}: {
  label: string;
  count: number;
  active: boolean;
  dot?: Severity;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      className={`scope-item ${active ? "is-active" : ""}`}
      aria-pressed={active}
      onClick={onClick}
    >
      {dot && <span className={`dot dot--${dot}`} aria-hidden />}
      <span className="scope-item-label">{label}</span>
      <span className="num scope-count">{count}</span>
    </button>
  );
}

function ScopeEmpty({
  queue,
  narrowed,
  onClearNarrowing,
  onOpenPalette,
}: {
  queue: QueueFilter["queue"];
  narrowed: boolean;
  onClearNarrowing: () => void;
  onOpenPalette: () => void;
}) {
  return (
    <div className="qlist-empty">
      <p className="empty-title">
        {narrowed ? "Nothing matches these filters" : `No findings in ${QUEUE_LABEL[queue]}`}
      </p>
      <p className="empty-body">
        {narrowed
          ? "The category, severity or text filter excludes everything in this scope. Nothing was deleted."
          : queue === "dismissed"
            ? "Nothing in this scan has been dismissed as a false positive."
            : queue === "decided"
              ? "No decisions recorded yet. Work the review scope and they collect here."
              : "Every finding in this scan already has a decision."}
      </p>
      <div className="callout-actions" style={{ justifyContent: "center" }}>
        {narrowed && (
          <button type="button" className="btn btn--sm" onClick={onClearNarrowing}>
            Clear filters
          </button>
        )}
        <button type="button" className="btn btn--sm btn--ghost" onClick={onOpenPalette}>
          Search every finding <span className="kbd">⌘K</span>
        </button>
      </div>
    </div>
  );
}

function ExportMenu({ scan }: { scan: ScanDetail }) {
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const hostRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    function onPointer(event: MouseEvent) {
      if (!hostRef.current?.contains(event.target as Node)) setOpen(false);
    }
    document.addEventListener("mousedown", onPointer);
    return () => document.removeEventListener("mousedown", onPointer);
  }, [open]);

  async function copyMarkdown() {
    await navigator.clipboard.writeText(scanToMarkdown(scan));
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  }

  return (
    <div className="popover-host" ref={hostRef}>
      <button
        type="button"
        className="chip-button"
        aria-expanded={open}
        aria-haspopup="dialog"
        onClick={() => setOpen((v) => !v)}
      >
        Export
      </button>
      {open && (
        <div className="popover" role="dialog" aria-label="Export this review">
          <div className="popover-head">
            <span className="section-label">Export</span>
          </div>
          <div className="dock-actions" style={{ justifyContent: "flex-start" }}>
            <button type="button" className="btn btn--sm" onClick={() => void copyMarkdown()}>
              {copied ? "Copied" : "Copy summary"}
            </button>
            <a className="btn btn--sm" href={exportUrl(scan.id, "json")}>
              JSON
            </a>
            <a className="btn btn--sm" href={exportUrl(scan.id, "sarif")}>
              SARIF
            </a>
          </div>
          <div className="popover-foot">
            <span>
              Every export carries the full scanner output plus the decisions you confirmed. A model
              suggestion you have not accepted is never written as a verdict.
            </span>
          </div>
        </div>
      )}
    </div>
  );
}

function CoverageStrip({ results }: { results: ScannerRunResult[] }) {
  if (results.length === 0) return null;
  const skipped = results.filter((r) => !r.ran);

  return (
    <div className={`coverage-strip ${skipped.length > 0 ? "coverage-strip--warn" : ""}`}>
      <span className="section-label">Checked</span>
      {results.map((r) => (
        <span key={r.name} className="coverage-item">
          <span className={`dot ${r.ran ? "dot--ok" : "dot--warn"}`} aria-hidden />
          {r.label}
          <span className="num text-faint">
            {r.ran ? r.finding_count : (r.skipped_reason ?? "skipped")}
          </span>
        </span>
      ))}
      {skipped.length > 0 && (
        <span className="coverage-note">
          {skipped.map((s) => s.label).join(", ")} did not run — an empty scope here is not a clean
          bill of health.
        </span>
      )}
    </div>
  );
}
