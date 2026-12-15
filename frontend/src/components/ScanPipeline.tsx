import type { ScanStatus } from "@/lib/types";

const STAGES = [
  { id: "clone", label: "Clone repository" },
  { id: "index", label: "Index files" },
  { id: "secrets", label: "Scan for secrets" },
  { id: "sast", label: "Static analysis" },
  { id: "sca", label: "Audit dependencies" },
  { id: "normalize", label: "Normalize findings" },
  { id: "ai_review", label: "Local AI review" },
  { id: "done", label: "Complete" },
] as const;

function stageIndex(step: string): number {
  if (step === "done") return STAGES.length - 1;
  const idx = STAGES.findIndex((s) => s.id === step);
  return idx >= 0 ? idx : 0;
}

export function ScanPipeline({
  currentStep,
  status,
}: {
  currentStep: string;
  status: ScanStatus;
}) {
  const current = stageIndex(currentStep);
  const failed = status === "failed";
  const completed = status === "completed";

  return (
    <ol className="pipeline">
      {STAGES.map((stage, i) => {
        const done = completed || i < current;
        const onStage = i === current && !completed;
        const state = failed && onStage ? "failed" : done ? "done" : onStage ? "active" : "pending";

        return (
          <li key={stage.id} className={`pipeline-stage is-${state}`}>
            <span className="pipeline-marker" aria-hidden />
            <span>{stage.label}</span>
            {state === "active" && <span className="pipeline-elapsed">running</span>}
            {state === "failed" && <span className="pipeline-elapsed">failed</span>}
          </li>
        );
      })}
    </ol>
  );
}

export function ScanLog({ lines }: { lines: string[] }) {
  return (
    <div className="log scroll">
      {lines.map((line, i) => (
        <div key={`${i}-${line}`} className="log-line">
          <span className="log-line-num">{String(i + 1).padStart(2, "0")}</span>
          <span>{line}</span>
        </div>
      ))}
    </div>
  );
}
