import time
from collections.abc import Callable, Awaitable
from datetime import datetime, timezone
from uuid import uuid4

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from backend.app.db.models import FindingRecord, ScanRecord
from backend.app.models.finding import (
    Finding,
    FindingCreate,
    ScanCreate,
    ScanDetail,
    ScanMeta,
    ScanStatus,
    ScanSummary,
    ScannerRunResult,
    AiTriageResult,
)
from backend.app.scanners.dependency import DependencyScanner
from backend.app.scanners.gitleaks import GitleaksScanner
from backend.app.scanners.semgrep import SemgrepScanner
from backend.app.services.git_service import GitService
from backend.app.services.normalizer import normalize_findings
from backend.app.services.ai_triage_service import run_scan_triage
from backend.app.services.llm.ollama_client import ensure_ai_ready
from backend.app.services.scanner_registry import SCANNER_META, get_scanners
from backend.app.services.token_service import TokenService
from backend.app.utils.repo_paths import normalize_finding_paths


ProgressCallback = Callable[[ScanStatus, str, str], Awaitable[None]]


class ScanOrchestrator:
    STEPS = [
        ("clone", ScanStatus.CLONING, "Cloning repository"),
        ("index", ScanStatus.INDEXING, "Indexing files"),
        ("secrets", ScanStatus.SCANNING, "Scanning for secrets"),
        ("sast", ScanStatus.SCANNING, "Running SAST analysis"),
        ("sca", ScanStatus.SCANNING, "Auditing dependencies"),
        ("normalize", ScanStatus.NORMALIZING, "Normalizing findings"),
        ("ai_review", ScanStatus.AI_REVIEWING, "AI review"),
    ]

    def __init__(
        self,
        session: AsyncSession,
        git_service: GitService | None = None,
        token_service: TokenService | None = None,
    ) -> None:
        self.session = session
        self.git_service = git_service or GitService(token_service)
        self.scanners = get_scanners()
        self._progress_callbacks: dict[str, list[ProgressCallback]] = {}

    def subscribe(self, scan_id: str, callback: ProgressCallback) -> None:
        self._progress_callbacks.setdefault(scan_id, []).append(callback)

    def unsubscribe_all(self, scan_id: str) -> None:
        self._progress_callbacks.pop(scan_id, None)

    async def _emit(self, scan_id: str, status: ScanStatus, step: str, message: str) -> None:
        record = await self.session.get(ScanRecord, scan_id)
        if record:
            record.status = status.value
            record.progress_step = step
            log = list(record.progress_log or [])
            log.append(message)
            record.progress_log = log[-100:]
            await self.session.commit()

        for cb in self._progress_callbacks.get(scan_id, []):
            await cb(status, step, message)

    async def create_scan(self, payload: ScanCreate) -> ScanRecord:
        scan_id = str(uuid4())
        record = ScanRecord(
            id=scan_id,
            repo_url=payload.repo_url,
            branch=payload.branch,
            status=ScanStatus.PENDING.value,
            progress_log=[],
            scan_meta={},
        )
        self.session.add(record)
        await self.session.commit()
        await self.session.refresh(record)
        return record

    async def run_scan(self, scan_id: str, provider: str | None = None) -> None:
        record = await self.session.get(ScanRecord, scan_id)
        if not record:
            return

        started = time.monotonic()
        record.scan_meta = dict(record.scan_meta or {})
        await self.session.commit()

        try:
            await ensure_ai_ready()
            clone_path = await self._step_clone(record, provider)
            file_count = await self._step_index(record, clone_path)
            raw_findings, scanner_results = await self._step_scan(record, clone_path)
            normalize_finding_paths(raw_findings, clone_path)
            findings = normalize_findings(raw_findings)
            await self._save_findings(scan_id, findings)

            await self._step_ai_review(record)

            duration = round(time.monotonic() - started, 1)
            record.scan_meta = {
                **(record.scan_meta or {}),
                "files_indexed": file_count,
                "duration_seconds": duration,
                "scanner_results": [r.model_dump() for r in scanner_results],
            }
            record.status = ScanStatus.COMPLETED.value
            record.progress_step = "done"
            record.completed_at = datetime.now(timezone.utc)
            await self._emit(
                scan_id,
                ScanStatus.COMPLETED,
                "done",
                f"Scan completed in {duration}s — {len(findings)} finding(s), AI reviewed",
            )
            await self.session.commit()
        except Exception as exc:
            duration = round(time.monotonic() - started, 1)
            record.scan_meta = {
                **(record.scan_meta or {}),
                "duration_seconds": duration,
                "scanner_results": (record.scan_meta or {}).get("scanner_results", []),
            }
            record.status = ScanStatus.FAILED.value
            record.error = str(exc)
            record.completed_at = datetime.now(timezone.utc)
            await self._emit(scan_id, ScanStatus.FAILED, "error", f"Scan failed: {exc}")
            await self.session.commit()
        finally:
            self.unsubscribe_all(scan_id)
            await self.git_service.cleanup(scan_id)

    async def _step_clone(self, record: ScanRecord, provider: str | None) -> "Path":
        from pathlib import Path

        await self._emit(record.id, ScanStatus.CLONING, "clone", "Cloning repository...")
        path = await self.git_service.clone(
            record.repo_url,
            record.id,
            branch=record.branch,
            provider=provider,
        )
        record.clone_path = str(path)
        await self.session.commit()
        await self._emit(record.id, ScanStatus.CLONING, "clone", f"Cloned to {path.name}")
        return Path(path)

    async def _step_index(self, record: ScanRecord, clone_path: "Path") -> int:
        await self._emit(record.id, ScanStatus.INDEXING, "index", "Indexing repository files...")
        categories = self.git_service.index_files(clone_path)
        total = sum(len(v) for v in categories.values())
        record.scan_meta = {**(record.scan_meta or {}), "files_indexed": total}
        await self.session.commit()
        await self._emit(
            record.id,
            ScanStatus.INDEXING,
            "index",
            f"Indexed {total} files across {len(categories)} categories",
        )
        return total

    async def _step_scan(
        self, record: ScanRecord, clone_path: "Path"
    ) -> tuple[list[FindingCreate], list[ScannerRunResult]]:
        all_findings: list[FindingCreate] = []
        scanner_results: list[ScannerRunResult] = []

        step_map = {
            GitleaksScanner.name: "secrets",
            SemgrepScanner.name: "sast",
            DependencyScanner.name: "sca",
        }

        for scanner in self.scanners:
            step = step_map.get(scanner.name, "scanning")
            meta = SCANNER_META.get(scanner.name, {})
            label = meta.get("label", scanner.name)
            available = await scanner.is_available()

            if not available:
                reason = "not installed"
                scanner_results.append(
                    ScannerRunResult(
                        name=scanner.name,
                        label=label,
                        ran=False,
                        skipped_reason=reason,
                    )
                )
                await self._emit(
                    record.id,
                    ScanStatus.SCANNING,
                    step,
                    f"{label} not installed — skipping",
                )
                continue

            await self._emit(
                record.id,
                ScanStatus.SCANNING,
                step,
                f"Running {label}...",
            )
            findings = await scanner.scan(clone_path)
            all_findings.extend(findings)
            scanner_results.append(
                ScannerRunResult(
                    name=scanner.name,
                    label=label,
                    ran=True,
                    finding_count=len(findings),
                )
            )
            await self._emit(
                record.id,
                ScanStatus.SCANNING,
                step,
                f"{label} found {len(findings)} issue(s)",
            )

        record.scan_meta = {
            **(record.scan_meta or {}),
            "scanner_results": [r.model_dump() for r in scanner_results],
        }
        await self.session.commit()
        await self._emit(record.id, ScanStatus.NORMALIZING, "normalize", "Normalizing and deduplicating...")
        return all_findings, scanner_results

    async def _step_ai_review(self, record: ScanRecord) -> None:
        await self._emit(
            record.id,
            ScanStatus.AI_REVIEWING,
            "ai_review",
            "Running local AI review on findings…",
        )
        record.status = ScanStatus.AI_REVIEWING.value
        record.progress_step = "ai_review"
        await self.session.commit()

        summary = await run_scan_triage(self.session, record.id, self.git_service)
        if summary.status == "failed" and summary.triaged == 0:
            raise RuntimeError(summary.message)

        await self._emit(
            record.id,
            ScanStatus.AI_REVIEWING,
            "ai_review",
            summary.message,
        )

    async def _save_findings(self, scan_id: str, findings: list[FindingCreate]) -> None:
        for f in findings:
            self.session.add(
                FindingRecord(
                    id=str(uuid4()),
                    scan_id=scan_id,
                    category=f.category.value,
                    severity=f.severity.value,
                    confidence=f.confidence.value,
                    title=f.title,
                    description=f.description,
                    file=f.file,
                    line_start=f.line_start,
                    line_end=f.line_end,
                    snippet=f.snippet,
                    rule_id=f.rule_id,
                    cwe=f.cwe,
                    remediation=f.remediation,
                    scanner=f.scanner,
                    raw_refs=f.raw_refs,
                    original_severity=f.severity.value,
                )
            )
        await self.session.commit()

    async def get_scan(self, scan_id: str) -> ScanDetail | None:
        record = await self.session.get(ScanRecord, scan_id)
        if not record:
            return None
        return await self._to_detail(record)

    async def list_scans(self, limit: int = 50) -> list[ScanSummary]:
        result = await self.session.execute(
            select(ScanRecord).order_by(ScanRecord.created_at.desc()).limit(limit)
        )
        records = result.scalars().all()
        summaries = []
        for record in records:
            summaries.append(await self._to_summary(record))
        return summaries

    def _parse_meta(self, record: ScanRecord) -> ScanMeta:
        raw = record.scan_meta or {}
        try:
            return ScanMeta.model_validate(raw)
        except Exception:
            return ScanMeta()

    async def _to_summary(self, record: ScanRecord) -> ScanSummary:
        counts = await self._finding_counts(record.id)
        meta = self._parse_meta(record)
        return ScanSummary(
            id=record.id,
            repo_url=record.repo_url,
            branch=record.branch,
            status=ScanStatus(record.status),
            created_at=record.created_at.isoformat(),
            completed_at=record.completed_at.isoformat() if record.completed_at else None,
            error=record.error,
            finding_counts=counts,
            files_indexed=meta.files_indexed,
            duration_seconds=meta.duration_seconds,
            job_id=meta.job_id,
        )

    async def _to_detail(self, record: ScanRecord) -> ScanDetail:
        result = await self.session.execute(
            select(FindingRecord).where(FindingRecord.scan_id == record.id)
        )
        finding_records = result.scalars().all()
        counts = await self._finding_counts(record.id)
        meta = self._parse_meta(record)

        findings = [
            self._finding_from_record(f)
            for f in finding_records
        ]

        return ScanDetail(
            id=record.id,
            repo_url=record.repo_url,
            branch=record.branch,
            status=ScanStatus(record.status),
            created_at=record.created_at.isoformat(),
            completed_at=record.completed_at.isoformat() if record.completed_at else None,
            error=record.error,
            finding_counts=counts,
            files_indexed=meta.files_indexed,
            duration_seconds=meta.duration_seconds,
            findings=findings,
            progress_step=record.progress_step,
            progress_log=record.progress_log or [],
            scanner_results=meta.scanner_results,
            ai_triage_run=meta.ai_triage,
        )

    def _finding_from_record(self, f: FindingRecord) -> Finding:
        from backend.app.models.finding import FindingCategory, Severity, Confidence

        ai_triage = None
        if f.ai_triage:
            try:
                ai_triage = AiTriageResult.model_validate(f.ai_triage)
            except Exception:
                ai_triage = None

        original = Severity(f.original_severity) if f.original_severity else None

        return Finding(
            id=f.id,
            scan_id=f.scan_id,
            category=FindingCategory(f.category),
            severity=Severity(f.severity),
            confidence=Confidence(f.confidence),
            title=f.title,
            description=f.description,
            file=f.file,
            line_start=f.line_start,
            line_end=f.line_end,
            snippet=f.snippet,
            rule_id=f.rule_id,
            cwe=f.cwe,
            remediation=f.remediation,
            scanner=f.scanner,
            raw_refs=f.raw_refs or [],
            is_false_positive=f.is_false_positive,
            original_severity=original,
            ai_triage=ai_triage,
            ai_verdict_accepted=f.ai_verdict_accepted,
        )

    async def _finding_counts(self, scan_id: str) -> dict[str, int]:
        result = await self.session.execute(
            select(FindingRecord).where(
                FindingRecord.scan_id == scan_id,
                FindingRecord.is_false_positive.is_(False),
            )
        )
        findings = result.scalars().all()
        counts: dict[str, int] = {}
        for f in findings:
            counts[f.severity] = counts.get(f.severity, 0) + 1
        return counts

    async def mark_false_positive(self, finding_id: str, is_fp: bool) -> bool:
        finding = await self.session.get(FindingRecord, finding_id)
        if not finding:
            return False
        finding.is_false_positive = is_fp
        await self.session.commit()
        return True
