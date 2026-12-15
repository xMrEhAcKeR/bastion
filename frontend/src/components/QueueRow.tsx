import type { Finding } from "@/lib/types";
import { findingState, formatRepoPath } from "@/lib/finding-display";
import { CheckIcon, XIcon } from "./ui/Icons";

/**
 * One line in the queue. Everything on it is scannable at a glance: severity as a dot,
 * the title, where it lives, and whether a decision has already been recorded. The row
 * is a grid row rather than a listbox option so the checkbox inside it reaches AT.
 */
export function QueueRow({
  finding,
  selected,
  checked,
  onSelect,
  onToggleCheck,
  showPath = true,
}: {
  finding: Finding;
  selected: boolean;
  checked: boolean;
  onSelect: () => void;
  onToggleCheck: () => void;
  showPath?: boolean;
}) {
  const state = findingState(finding);
  const path = finding.file ? formatRepoPath(finding.file) : "";
  const location = path
    ? `${path}${finding.line_start != null ? `:${finding.line_start}` : ""}`
    : "";
  const awaitingVerdict = state === "open" && Boolean(finding.ai_triage);

  return (
    <div
      role="row"
      id={`finding-${finding.id}`}
      aria-selected={selected}
      className={`frow ${selected ? "is-selected" : ""} ${checked ? "is-checked" : ""} ${
        state === "dismissed" ? "is-dismissed" : ""
      }`}
    >
      <span role="gridcell" className="frow-check">
        <input
          type="checkbox"
          checked={checked}
          onChange={onToggleCheck}
          aria-label={`Select ${finding.title}`}
        />
      </span>

      <button role="gridcell" type="button" className="frow-main" onClick={onSelect}>
        <span className={`dot dot--${finding.severity}`} aria-hidden />
        <span className="frow-title">{finding.title}</span>
      </button>

      {showPath && (
        <span role="gridcell" className="frow-path" title={location}>
          {location}
        </span>
      )}

      <span role="gridcell" className="frow-state">
        {state === "decided" && (
          <span
            className={`frow-mark ${finding.ai_verdict_accepted ? "is-accepted" : "is-rejected"}`}
            title={finding.ai_verdict_accepted ? "You accepted the suggestion" : "You rejected the suggestion"}
          >
            {finding.ai_verdict_accepted ? <CheckIcon size={11} /> : <XIcon size={11} />}
          </span>
        )}
        {state === "dismissed" && <span className="badge badge--neutral">Dismissed</span>}
        {awaitingVerdict && <span className="badge badge--accent">AI</span>}
      </span>
    </div>
  );
}
