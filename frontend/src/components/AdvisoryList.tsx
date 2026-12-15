import type { Advisory } from "@/lib/advisory";

/**
 * Structured view of the advisories behind a dependency finding. The scanner ships
 * these as one serialized blob; a reviewer needs the title, the affected range and
 * the advisory link to decide whether the repo is actually exposed.
 */
export function AdvisoryList({ advisories }: { advisories: Advisory[] }) {
  return (
    <ul className="advisories">
      {advisories.map((advisory, i) => (
        <li key={advisory.url ?? `${advisory.title}-${i}`} className="advisory">
          <span
            className={`dot ${advisory.severity ? `dot--${advisory.severity}` : ""} advisory-dot`}
            aria-hidden
          />
          <div className="advisory-body">
            <p className="advisory-title">{advisory.title}</p>
            <p className="advisory-meta">
              {advisory.severity && (
                <span className="advisory-fact capitalize">{advisory.severity}</span>
              )}
              {advisory.range && (
                <span className="advisory-fact">
                  affects <span className="mono">{advisory.range}</span>
                </span>
              )}
              {advisory.cwe.map((cwe) => (
                <span key={cwe} className="advisory-fact">
                  {cwe}
                </span>
              ))}
              <span className="advisory-fact" title={advisory.cvssVector ?? undefined}>
                {advisory.cvss != null ? `CVSS ${advisory.cvss.toFixed(1)}` : "no CVSS score"}
              </span>
            </p>
          </div>
          {advisory.url && (
            <a
              className="advisory-link mono"
              href={advisory.url}
              target="_blank"
              rel="noopener noreferrer"
            >
              {advisory.id ?? "advisory"} ↗
            </a>
          )}
        </li>
      ))}
    </ul>
  );
}
