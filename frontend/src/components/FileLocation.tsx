import { formatRepoPath } from "@/lib/finding-display";

export function FileLocation({ file, line }: { file: string; line?: number | null }) {
  return (
    <div className="file-path">
      <span className="text-primary">{formatRepoPath(file)}</span>
      {line != null && <span className="file-path-line">:{line}</span>}
    </div>
  );
}
