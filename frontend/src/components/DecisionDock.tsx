"use client";

import { useState } from "react";
import type { Finding } from "@/lib/types";
import { BanIcon, CheckIcon, SkipIcon, XIcon } from "./ui/Icons";

type Kind = "accept" | "reject" | "dismiss";

/**
 * The decision is the point of the screen, so it gets the widest, largest, most central
 * controls on it — not a thin bar under the fold. Every button here is also one keystroke
 * that decides and advances, and every state it records stays visible on the next visit:
 * the recorded decision is shown pressed, `u` takes it back to genuinely undecided, and
 * nothing here is a one-way door.
 */
export function DecisionDock({
  finding,
  onAccept,
  onReject,
  onToggleFalsePositive,
  onSkip,
  onUndo,
  canUndo,
  note,
}: {
  finding: Finding;
  onAccept: () => Promise<void> | void;
  onReject: () => Promise<void> | void;
  onToggleFalsePositive: () => Promise<void> | void;
  onSkip: () => void;
  onUndo: () => Promise<void> | void;
  canUndo: boolean;
  /** An inline complaint from the last keystroke — stays next to the control that failed. */
  note?: string | null;
}) {
  const [busy, setBusy] = useState<Kind | null>(null);

  const triage = finding.ai_triage;
  const accepted = finding.ai_verdict_accepted;
  const dismissed = finding.is_false_positive;
  const decided = accepted != null;

  async function run(kind: Kind, action: () => Promise<void> | void) {
    setBusy(kind);
    try {
      await action();
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="dock">
      <div className="dock-state">
        {dismissed ? (
          <>
            <span className="badge badge--neutral">Dismissed as a false positive</span>
            <span>by you — it stays in the scan and in the Dismissed queue</span>
          </>
        ) : decided ? (
          <>
            <span className={`badge ${accepted ? "badge--ok" : "badge--neutral"}`}>
              {accepted ? "Suggestion accepted" : "Suggestion rejected"}
            </span>
            <span>by you — press the other button to change it</span>
          </>
        ) : triage ? (
          <span>
            The model suggests something on this finding. Nothing is applied until you decide.
          </span>
        ) : (
          <span>
            No model suggestion here — decide on the scanner evidence above.
          </span>
        )}
        {canUndo && (
          <button type="button" className="btn btn--sm" onClick={() => void onUndo()}>
            Undo <span className="kbd">u</span>
          </button>
        )}
      </div>

      <div className="dock-actions">
        <button
          type="button"
          className="btn btn--ok btn--decide"
          disabled={busy != null || !triage}
          aria-pressed={triage ? accepted === true : undefined}
          title={
            triage
              ? "Accept the model's suggestion and go to the next finding (a)"
              : "There is no model suggestion on this finding to accept"
          }
          onClick={() => run("accept", onAccept)}
        >
          <CheckIcon size={15} />
          {busy === "accept" ? "Applying…" : "Accept"}
          <span className="kbd">a</span>
        </button>

        <button
          type="button"
          className="btn btn--decide"
          disabled={busy != null || !triage}
          aria-pressed={triage ? accepted === false : undefined}
          title={
            triage
              ? "Reject the model's suggestion and go to the next finding (r)"
              : "There is no model suggestion on this finding to reject"
          }
          onClick={() => run("reject", onReject)}
        >
          <XIcon size={15} />
          {busy === "reject" ? "Saving…" : "Reject"}
          <span className="kbd">r</span>
        </button>

        <button
          type="button"
          className="btn btn--decide"
          disabled={busy != null}
          aria-pressed={dismissed}
          title={
            dismissed
              ? "Reopen this finding and put it back in the review queue (f)"
              : "Dismiss as a false positive — it stays in the scan (f)"
          }
          onClick={() => run("dismiss", onToggleFalsePositive)}
        >
          <BanIcon size={15} />
          {busy === "dismiss" ? "Saving…" : dismissed ? "Reopen finding" : "False positive"}
          <span className="kbd">f</span>
        </button>

        <button
          type="button"
          className="btn btn--ghost btn--decide"
          onClick={onSkip}
          title="Leave this one undecided and go to the next (s)"
        >
          <SkipIcon size={14} />
          Skip
          <span className="kbd">s</span>
        </button>
      </div>

      {note ? (
        <p className="dock-note dock-note--bad" role="status">
          {note}
        </p>
      ) : (
        <p className="dock-note">
          {triage
            ? "Accept and reject record your decision on the model's suggestion, not the model's own opinion. Exports carry the scanner data plus only the decisions you confirmed."
            : "Accept and reject apply to a model suggestion; this finding has none yet. Run the AI review from the banner above, or dismiss it on the scanner evidence."}
        </p>
      )}
    </div>
  );
}
