import Link from "next/link";
import type { ScannerRunResult } from "@/lib/types";

/** Scanner name → the package that provides it, so the fix names only what is missing. */
const INSTALL_NAME: Record<string, string> = {
  gitleaks: "gitleaks",
  semgrep: "semgrep",
};

export function EmptyScanResult({ scannerResults }: { scannerResults?: ScannerRunResult[] }) {
  const results = scannerResults ?? [];
  const ran = results.filter((r) => r.ran);
  const skipped = results.filter((r) => !r.ran);
  const installable = skipped.map((s) => INSTALL_NAME[s.name]).filter(Boolean);

  return (
    <div className="card">
      <div className="empty">
        <p className="empty-title">No findings</p>
        <p className="empty-body">
          {ran.length > 0
            ? `${ran.map((r) => r.label).join(", ")} completed without reporting an issue.`
            : "The scan completed without reporting an issue."}{" "}
          Coverage depends on which scanners are installed — a clean result is not proof the code is
          secure.
        </p>

        {skipped.length > 0 && (
          <div className="callout callout--warn mx-auto mt-6 max-w-lg text-left">
            <div>
              <p className="callout-title">Partial coverage</p>
              <p className="callout-body">
                {skipped.map((s) => `${s.label} (${s.skipped_reason ?? "skipped"})`).join(", ")} did
                not run, so nothing here rules out what {skipped.length === 1 ? "it covers" : "they cover"}.
              </p>
              {installable.length > 0 && (
                <pre className="code-block">brew install {installable.join(" ")}</pre>
              )}
              <div className="callout-actions">
                <Link href="/" className="btn btn--sm">
                  Run the review again
                </Link>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
