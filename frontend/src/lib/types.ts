export type Severity = "critical" | "high" | "medium" | "low" | "info";
export type Confidence = "confirmed" | "likely" | "needs_review";
export type ScanStatus =
  | "pending"
  | "cloning"
  | "indexing"
  | "scanning"
  | "normalizing"
  | "ai_reviewing"
  | "completed"
  | "failed"
  | "cancelled";

export type ScanJobMode = "batch";
export type ScanJobStatus = "pending" | "running" | "completed" | "failed";

export type AiVerdict = "keep" | "dismiss" | "needs_review";

export interface AiTriageResult {
  verdict: AiVerdict;
  suggested_severity: Severity;
  confidence: number;
  reasoning: string;
  model: string;
  triaged_at: string;
}

export interface AiStatus {
  enabled: boolean;
  reachable: boolean;
  model: string;
  model_ready: boolean;
  message: string;
}

export interface TriageSummary {
  scan_id: string;
  triaged: number;
  skipped: number;
  errors: number;
  message: string;
  status?: "running" | "completed" | "failed";
  pending?: number;
  total?: number;
}

export interface DatabaseClearResult {
  scans_deleted: number;
  findings_deleted: number;
  clones_cleared: number;
  message: string;
}

export interface AiTriageRunMeta {
  status: "running" | "completed" | "failed";
  triaged: number;
  errors: number;
  total: number;
  message: string;
  last_run?: string | null;
  model?: string | null;
}

export interface Finding {
  id: string;
  scan_id: string;
  category: string;
  severity: Severity;
  confidence: Confidence;
  title: string;
  description: string;
  file: string;
  line_start: number | null;
  line_end: number | null;
  snippet: string;
  rule_id: string;
  cwe: string;
  remediation: string;
  scanner: string;
  /** Scanner-supplied identifiers — package names for dependency findings. */
  raw_refs?: string[];
  is_false_positive: boolean;
  original_severity?: Severity | null;
  ai_triage?: AiTriageResult | null;
  ai_verdict_accepted?: boolean | null;
}

export interface ScanSummary {
  id: string;
  repo_url: string;
  branch: string | null;
  status: ScanStatus;
  created_at: string;
  completed_at: string | null;
  error: string | null;
  finding_counts: Record<string, number>;
  files_indexed?: number;
  duration_seconds?: number | null;
  job_id?: string | null;
}

export interface ScannerRunResult {
  name: string;
  label: string;
  ran: boolean;
  finding_count: number;
  skipped_reason?: string | null;
}

export interface ScanDetail extends ScanSummary {
  findings: Finding[];
  progress_step: string;
  progress_log: string[];
  scanner_results?: ScannerRunResult[];
  ai_triage_run?: AiTriageRunMeta | null;
}

export interface ActivityDay {
  date: string;
  scans: number;
  findings: number;
}

export interface StatsOverview {
  total_scans: number;
  completed_scans: number;
  failed_scans: number;
  total_findings: number;
  findings_by_severity: Record<string, number>;
  activity: ActivityDay[];
}

export interface ProgressEvent {
  scan_id: string;
  status: ScanStatus;
  step: string;
  message: string;
  timestamp: string;
}

export interface TokenStatus {
  provider: "gitlab";
  configured: boolean;
}

export interface ScannerStatus {
  name: string;
  label: string;
  category: string;
  description: string;
  available: boolean;
}

export interface JobSummary {
  id: string;
  mode: ScanJobMode;
  status: ScanJobStatus;
  created_at: string;
  completed_at: string | null;
  total_repos: number;
  completed_repos: number;
  failed_repos: number;
  error: string | null;
}

export interface JobRepoSummary {
  scan_id: string;
  repo_url: string;
  status: ScanStatus;
  finding_counts: Record<string, number>;
  error: string | null;
}

export interface JobDetail extends JobSummary {
  repos: JobRepoSummary[];
}
