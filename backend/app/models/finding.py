from enum import Enum
from uuid import uuid4

from typing import Literal

from pydantic import BaseModel, Field


class FindingCategory(str, Enum):
    SECRET = "secret"
    VULNERABILITY = "vulnerability"
    MISCONFIGURATION = "misconfiguration"
    DEPENDENCY = "dependency"


class Severity(str, Enum):
    CRITICAL = "critical"
    HIGH = "high"
    MEDIUM = "medium"
    LOW = "low"
    INFO = "info"


class Confidence(str, Enum):
    CONFIRMED = "confirmed"
    LIKELY = "likely"
    NEEDS_REVIEW = "needs_review"


class FindingCreate(BaseModel):
    category: FindingCategory
    severity: Severity
    confidence: Confidence
    title: str
    description: str = ""
    file: str = ""
    line_start: int | None = None
    line_end: int | None = None
    snippet: str = ""
    rule_id: str = ""
    cwe: str = ""
    remediation: str = ""
    scanner: str = ""
    raw_refs: list[str] = Field(default_factory=list)


class Finding(FindingCreate):
    id: str = Field(default_factory=lambda: str(uuid4()))
    scan_id: str = ""
    is_false_positive: bool = False
    original_severity: Severity | None = None
    ai_triage: "AiTriageResult | None" = None
    ai_verdict_accepted: bool | None = None


class AiVerdict(str, Enum):
    KEEP = "keep"
    DISMISS = "dismiss"
    NEEDS_REVIEW = "needs_review"


class AiTriageResult(BaseModel):
    verdict: AiVerdict
    suggested_severity: Severity
    confidence: float
    reasoning: str
    model: str
    triaged_at: str


class AiStatus(BaseModel):
    enabled: bool
    reachable: bool
    model: str
    model_ready: bool
    message: str


class TriageSummary(BaseModel):
    scan_id: str
    triaged: int
    skipped: int
    errors: int
    message: str
    status: Literal["running", "completed", "failed"] = "completed"
    pending: int = 0
    total: int = 0


class AiTriageRunMeta(BaseModel):
    status: Literal["running", "completed", "failed"] = "completed"
    triaged: int = 0
    errors: int = 0
    total: int = 0
    message: str = ""
    last_run: str | None = None
    model: str | None = None


class AiVerdictRequest(BaseModel):
    """`null` clears the decision and reverts whatever accepting it applied —
    the reviewer can get back to "not yet decided", not just to the opposite verdict."""

    accepted: bool | None


class ScanStatus(str, Enum):
    PENDING = "pending"
    CLONING = "cloning"
    INDEXING = "indexing"
    SCANNING = "scanning"
    NORMALIZING = "normalizing"
    AI_REVIEWING = "ai_reviewing"
    COMPLETED = "completed"
    FAILED = "failed"
    CANCELLED = "cancelled"


class ScanJobMode(str, Enum):
    BATCH = "batch"


class ScanJobStatus(str, Enum):
    PENDING = "pending"
    RUNNING = "running"
    COMPLETED = "completed"
    FAILED = "failed"


class ScanCreate(BaseModel):
    repo_url: str
    branch: str | None = None
    provider: str | None = None  # always gitlab


class ScanSummary(BaseModel):
    id: str
    repo_url: str
    branch: str | None
    status: ScanStatus
    created_at: str
    completed_at: str | None = None
    error: str | None = None
    finding_counts: dict[str, int] = Field(default_factory=dict)
    files_indexed: int = 0
    duration_seconds: float | None = None
    job_id: str | None = None


class ScanDetail(ScanSummary):
    findings: list[Finding] = Field(default_factory=list)
    progress_step: str = ""
    progress_log: list[str] = Field(default_factory=list)
    scanner_results: list["ScannerRunResult"] = Field(default_factory=list)
    ai_triage_run: AiTriageRunMeta | None = None


class ScanProgressEvent(BaseModel):
    scan_id: str
    status: ScanStatus
    step: str
    message: str
    timestamp: str


class TokenProvider(str, Enum):
    GITLAB = "gitlab"


class TokenStatus(BaseModel):
    provider: TokenProvider
    configured: bool


class ScannerStatus(BaseModel):
    name: str
    label: str
    category: str
    description: str
    available: bool


class ScannerRunResult(BaseModel):
    name: str
    label: str
    ran: bool
    finding_count: int = 0
    skipped_reason: str | None = None


class ScanMeta(BaseModel):
    files_indexed: int = 0
    duration_seconds: float | None = None
    scanner_results: list[ScannerRunResult] = Field(default_factory=list)
    ai_triage: AiTriageRunMeta | None = None
    job_id: str | None = None


class ActivityDay(BaseModel):
    date: str
    scans: int
    findings: int


class StatsOverview(BaseModel):
    total_scans: int
    completed_scans: int
    failed_scans: int
    total_findings: int
    findings_by_severity: dict[str, int] = Field(default_factory=dict)
    activity: list[ActivityDay] = Field(default_factory=list)


class FalsePositiveRequest(BaseModel):
    finding_id: str
    is_false_positive: bool = True


class DatabaseClearResult(BaseModel):
    scans_deleted: int
    findings_deleted: int
    clones_cleared: int
    message: str


class JobCreate(BaseModel):
    mode: ScanJobMode
    urls: list[str] = Field(default_factory=list)


class JobRepoSummary(BaseModel):
    scan_id: str
    repo_url: str
    status: ScanStatus
    finding_counts: dict[str, int] = Field(default_factory=dict)
    error: str | None = None


class JobSummary(BaseModel):
    id: str
    mode: ScanJobMode
    status: ScanJobStatus
    created_at: str
    completed_at: str | None = None
    total_repos: int = 0
    completed_repos: int = 0
    failed_repos: int = 0
    error: str | None = None


class JobDetail(JobSummary):
    repos: list[JobRepoSummary] = Field(default_factory=list)
