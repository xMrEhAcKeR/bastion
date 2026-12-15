import type { Severity } from "./types";
import { SEVERITIES } from "./severity";

/**
 * npm audit hands the backend a list of advisory objects and the backend stores
 * `str(...)` of it in `description`. That is a Python repr, not JSON: single-quoted
 * strings, `None`/`True`/`False`. Parse it back so the console can show the CVE
 * title, affected range, CWE and CVSS instead of a wall of punctuation.
 */
function parsePythonLiteral(src: string): unknown {
  let i = 0;

  function ws(): void {
    while (i < src.length && /\s/.test(src[i])) i += 1;
  }

  function str(): string {
    const quote = src[i];
    i += 1;
    let out = "";
    while (i < src.length) {
      const ch = src[i];
      i += 1;
      if (ch === "\\") {
        const next = src[i];
        i += 1;
        out += next === "n" ? "\n" : next === "t" ? "\t" : next;
        continue;
      }
      if (ch === quote) return out;
      out += ch;
    }
    throw new Error("unterminated string");
  }

  function bare(): unknown {
    const start = i;
    while (i < src.length && !/[,\]}):]/.test(src[i])) i += 1;
    const raw = src.slice(start, i).trim();
    if (raw === "None") return null;
    if (raw === "True") return true;
    if (raw === "False") return false;
    if (raw !== "" && Number.isFinite(Number(raw))) return Number(raw);
    throw new Error(`unexpected token: ${raw.slice(0, 24)}`);
  }

  function seq(close: string): unknown[] {
    i += 1;
    const out: unknown[] = [];
    ws();
    if (src[i] === close) {
      i += 1;
      return out;
    }
    for (;;) {
      out.push(value());
      ws();
      if (src[i] === ",") {
        i += 1;
        ws();
        if (src[i] === close) {
          i += 1;
          return out;
        }
        continue;
      }
      if (src[i] === close) {
        i += 1;
        return out;
      }
      throw new Error("malformed sequence");
    }
  }

  function mapping(): Record<string, unknown> {
    i += 1;
    const out: Record<string, unknown> = {};
    ws();
    if (src[i] === "}") {
      i += 1;
      return out;
    }
    for (;;) {
      ws();
      const key = value();
      ws();
      if (src[i] !== ":") throw new Error("malformed mapping");
      i += 1;
      out[String(key)] = value();
      ws();
      if (src[i] === ",") {
        i += 1;
        ws();
        if (src[i] === "}") {
          i += 1;
          return out;
        }
        continue;
      }
      if (src[i] === "}") {
        i += 1;
        return out;
      }
      throw new Error("malformed mapping");
    }
  }

  function value(): unknown {
    ws();
    const ch = src[i];
    if (ch === "[") return seq("]");
    if (ch === "(") return seq(")");
    if (ch === "{") return mapping();
    if (ch === "'" || ch === '"') return str();
    return bare();
  }

  const parsed = value();
  ws();
  if (i < src.length) throw new Error("trailing input");
  return parsed;
}

export interface Advisory {
  /** Human title of the advisory — the thing a reviewer actually reads. */
  title: string;
  package?: string;
  severity?: Severity;
  /** Version range the advisory applies to, e.g. `>=4.0.0 <4.0.4`. */
  range?: string;
  cwe: string[];
  /** Null when the advisory carries no score — npm reports 0, which is not the same as "harmless". */
  cvss: number | null;
  cvssVector?: string;
  url?: string;
  id?: string;
}

function asString(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function asSeverity(value: unknown): Severity | undefined {
  const text = asString(value)?.toLowerCase();
  return text && (SEVERITIES as string[]).includes(text) ? (text as Severity) : undefined;
}

/** Last path segment of a GHSA/CVE advisory URL — a short, citable id. */
function advisoryId(url: string | undefined): string | undefined {
  if (!url) return undefined;
  const segment = url.split(/[/?#]/).filter(Boolean).pop();
  return segment && /^(GHSA|CVE)-/i.test(segment) ? segment : undefined;
}

function toAdvisory(raw: unknown): Advisory | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const row = raw as Record<string, unknown>;
  const title = asString(row.title);
  const url = asString(row.url);
  if (!title && !url) return null;

  const cvssRaw = row.cvss;
  let cvss: number | null = null;
  let cvssVector: string | undefined;
  if (cvssRaw && typeof cvssRaw === "object") {
    const score = (cvssRaw as Record<string, unknown>).score;
    if (typeof score === "number" && score > 0) cvss = score;
    cvssVector = asString((cvssRaw as Record<string, unknown>).vectorString);
  } else if (typeof cvssRaw === "number" && cvssRaw > 0) {
    cvss = cvssRaw;
  }

  const cweRaw = row.cwe;
  const cwe = Array.isArray(cweRaw)
    ? cweRaw.map(asString).filter((c): c is string => Boolean(c))
    : [asString(cweRaw)].filter((c): c is string => Boolean(c));

  return {
    title: title ?? url ?? "Advisory",
    package: asString(row.name) ?? asString(row.dependency),
    severity: asSeverity(row.severity),
    range: asString(row.range),
    cwe,
    cvss,
    cvssVector,
    url,
    id: advisoryId(url),
  };
}

/**
 * Returns the advisories embedded in a scanner description, or null when the text
 * is ordinary prose (Semgrep/Gitleaks) and should be rendered as-is.
 */
export function parseAdvisories(description: string): Advisory[] | null {
  const text = description.trim();
  if (!text.startsWith("[") && !text.startsWith("{")) return null;

  let parsed: unknown;
  try {
    parsed = parsePythonLiteral(text);
  } catch {
    return null;
  }

  const rows = Array.isArray(parsed) ? parsed : [parsed];
  const advisories = rows.map(toAdvisory).filter((a): a is Advisory => a !== null);
  return advisories.length > 0 ? advisories : null;
}

/**
 * npm audit reports a transitive vulnerability as a bare list of the packages the
 * vulnerability arrives through, and the backend stores `str(['cacache'])`. It is
 * too short to trip the serialized-blob guard, so it used to render as the literal
 * text `['cacache']` under "Why it matters". Return the chain so the console can
 * state what it means instead.
 */
export function parseDependencyChain(description: string): string[] | null {
  const text = description.trim();
  if (!text.startsWith("[")) return null;

  let parsed: unknown;
  try {
    parsed = parsePythonLiteral(text);
  } catch {
    return null;
  }

  if (!Array.isArray(parsed) || parsed.length === 0) return null;
  if (!parsed.every((entry) => typeof entry === "string" && entry.trim())) return null;
  return (parsed as string[]).map((entry) => entry.trim());
}
