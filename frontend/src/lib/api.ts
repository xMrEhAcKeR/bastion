import type {
  Finding,
  ScanDetail,
  ScanSummary,
  ScannerStatus,
  StatsOverview,
  AiStatus,
  TriageSummary,
  TokenStatus,
  DatabaseClearResult,
  JobSummary,
  JobDetail,
  ScanJobMode,
} from "./types";

/** Same-origin /api/* is proxied to the backend via next.config rewrites. */
const API_BASE = process.env.NEXT_PUBLIC_API_URL ?? "";

class ApiError extends Error {
  constructor(
    message: string,
    public readonly isNetworkError = false,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

async function request<T>(path: string, options?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${API_BASE}${path}`, {
      ...options,
      headers: {
        "Content-Type": "application/json",
        ...options?.headers,
      },
    });
  } catch {
    throw new ApiError(
      "Cannot reach the backend. Start it with: make backend (or make dev)",
      true,
    );
  }

    if (!res.ok) {
    let detail = `Request failed (${res.status})`;
    try {
      const body = await res.json();
      if (typeof body.detail === "string") {
        detail = body.detail;
      } else if (Array.isArray(body.detail)) {
        detail = body.detail.map((d: { msg?: string }) => d.msg).filter(Boolean).join(", ");
      } else if (body.message) {
        detail = body.message;
      }
    } catch {
      const text = await res.text().catch(() => "");
      if (text && !text.startsWith("Internal Server Error")) detail = text;
    }
    throw new ApiError(detail);
  }

  return res.json();
}

export async function createScan(
  repoUrl: string,
  branch?: string,
  provider?: string,
): Promise<ScanSummary> {
  return request<ScanSummary>("/api/scans", {
    method: "POST",
    body: JSON.stringify({
      repo_url: repoUrl,
      branch: branch || null,
      provider: provider || null,
    }),
  });
}

export async function createJob(mode: ScanJobMode, urls: string[] = []): Promise<JobSummary> {
  return request<JobSummary>("/api/jobs", {
    method: "POST",
    body: JSON.stringify({ mode, urls }),
  });
}

export async function listJobs(): Promise<JobSummary[]> {
  return request<JobSummary[]>("/api/jobs");
}

export async function getJob(jobId: string): Promise<JobDetail> {
  return request<JobDetail>(`/api/jobs/${jobId}`);
}

export async function listScans(): Promise<ScanSummary[]> {
  return request<ScanSummary[]>("/api/scans");
}

export async function getScan(scanId: string): Promise<ScanDetail> {
  return request<ScanDetail>(`/api/scans/${scanId}`);
}

export async function markFalsePositive(findingId: string, isFalsePositive = true): Promise<void> {
  await request("/api/findings/false-positive", {
    method: "POST",
    body: JSON.stringify({ finding_id: findingId, is_false_positive: isFalsePositive }),
  });
}

export async function listTokens(): Promise<TokenStatus[]> {
  return request<TokenStatus[]>("/api/tokens");
}

export async function listScanners(): Promise<ScannerStatus[]> {
  return request<ScannerStatus[]>("/api/scanners");
}

export async function getStatsOverview(): Promise<StatsOverview> {
  return request<StatsOverview>("/api/stats/overview");
}

export async function getAiStatus(): Promise<AiStatus> {
  return request<AiStatus>("/api/ai/status");
}

export async function runScanTriage(scanId: string): Promise<TriageSummary> {
  return request<TriageSummary>(`/api/scans/${scanId}/triage`, { method: "POST" });
}

/** `accepted: null` clears the decision — the reviewer's undo path back to undecided. */
export async function submitAiVerdict(
  findingId: string,
  accepted: boolean | null,
): Promise<void> {
  await request(`/api/findings/${findingId}/ai-verdict`, {
    method: "POST",
    body: JSON.stringify({ accepted }),
  });
}

export async function clearScanDatabase(): Promise<DatabaseClearResult> {
  return request<DatabaseClearResult>("/api/database/clear", { method: "POST" });
}

export function exportUrl(scanId: string, format: "json" | "sarif"): string {
  return `${API_BASE}/api/scans/${scanId}/export/${format}`;
}

export function wsUrl(scanId: string): string {
  if (typeof window !== "undefined") {
    const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
    return `${proto}//${window.location.host}/api/ws/scans/${scanId}`;
  }
  const base = (process.env.NEXT_PUBLIC_API_URL ?? "http://127.0.0.1:8001").replace(/^http/, "ws");
  return `${base}/api/ws/scans/${scanId}`;
}

export { ApiError };
export type {
  Finding,
  ScanDetail,
  ScanSummary,
  ScannerStatus,
  StatsOverview,
  AiStatus,
  TriageSummary,
  TokenStatus,
  DatabaseClearResult,
  JobSummary,
  JobDetail,
  ScanJobMode,
};
