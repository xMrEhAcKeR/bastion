/** Must match the backend `SCA_GITLAB_HOST`; `make frontend` passes it through from `.env`. */
export const GITLAB_HOST = process.env.NEXT_PUBLIC_GITLAB_HOST || "gitlab.example.com";

export type RepoProvider = "gitlab";

function parseRepoUrl(input: string): URL | null {
  try {
    const trimmed = input.trim();
    if (!trimmed || trimmed.startsWith("git@")) return null;
    const href = trimmed.startsWith("http") ? trimmed : `https://${trimmed}`;
    return new URL(href);
  } catch {
    return null;
  }
}

function pathSegments(pathname: string): string[] {
  return pathname.replace(/\/$/, "").split("/").filter(Boolean);
}

export function isValidRepoUrl(input: string): boolean {
  const trimmed = input.trim();
  if (!trimmed) return false;

  if (trimmed.startsWith("git@")) {
    return new RegExp(`^git@${GITLAB_HOST.replace(".", "\\.")}:[\\w./-]+$`).test(trimmed);
  }

  const parsed = parseRepoUrl(trimmed);
  if (!parsed) return false;

  if (parsed.hostname.toLowerCase() !== GITLAB_HOST) return false;

  return pathSegments(parsed.pathname).length >= 2;
}

export function detectProvider(input: string): RepoProvider | null {
  return isValidRepoUrl(input) ? "gitlab" : null;
}

export function normalizeRepoUrl(input: string): string {
  let url = input.trim();
  if (url.startsWith("git@")) return url;
  if (!url.startsWith("http")) url = `https://${url}`;
  const parsed = new URL(url);
  let path = parsed.pathname.replace(/\/$/, "");
  if (path.includes("/-/")) {
    path = path.split("/-/")[0];
  }
  if (path.endsWith(".git")) path = path.slice(0, -4);
  return `${parsed.origin}${path}`;
}

export function displayRepoName(url: string): string {
  try {
    const normalized = normalizeRepoUrl(url);
    if (normalized.startsWith("git@")) {
      return normalized.split(":").pop()?.replace(".git", "") ?? url;
    }
    const parts = new URL(normalized).pathname.split("/").filter(Boolean);
    return parts.slice(-3).join("/") || parts.join("/") || url;
  } catch {
    return url;
  }
}

export function parseRepoUrls(text: string): { valid: string[]; invalid: number } {
  const lines = text.split(/\r?\n/);
  const seen = new Set<string>();
  const valid: string[] = [];
  let invalid = 0;

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    if (!isValidRepoUrl(trimmed)) {
      invalid += 1;
      continue;
    }
    const normalized = normalizeRepoUrl(trimmed);
    if (!seen.has(normalized)) {
      seen.add(normalized);
      valid.push(normalized);
    }
  }

  return { valid, invalid };
}
