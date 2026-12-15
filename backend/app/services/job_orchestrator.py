import asyncio
from datetime import datetime, timezone
from uuid import uuid4

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from backend.app.config import settings
from backend.app.db.models import ScanJobRecord, ScanRecord
from backend.app.db.session import async_session
from backend.app.models.finding import (
    JobCreate,
    JobDetail,
    JobRepoSummary,
    JobSummary,
    ScanJobMode,
    ScanJobStatus,
    ScanStatus,
)
from backend.app.services.git_service import GitService
from backend.app.services.llm.ollama_client import ensure_ai_ready
from backend.app.services.scan_orchestrator import ScanOrchestrator
from backend.app.services.token_service import TokenService


class JobOrchestrator:
    def __init__(
        self,
        session: AsyncSession,
        token_service: TokenService | None = None,
    ) -> None:
        self.session = session
        self.token_service = token_service or TokenService()
        self.git_service = GitService(self.token_service)

    async def create_job(self, payload: JobCreate) -> ScanJobRecord:
        await ensure_ai_ready()

        if payload.mode != ScanJobMode.BATCH:
            raise ValueError(f"Unsupported job mode: {payload.mode}")

        urls = self._normalize_urls(payload.urls)
        if not urls:
            raise ValueError("At least one valid repository URL is required")

        job_id = str(uuid4())
        scan_ids: list[str] = []

        for url in urls:
            scan_id = str(uuid4())
            provider = self.git_service.detect_provider(url)
            self.session.add(
                ScanRecord(
                    id=scan_id,
                    repo_url=url,
                    branch=None,
                    status=ScanStatus.PENDING.value,
                    progress_log=[],
                    scan_meta={"job_id": job_id, "provider": provider},
                )
            )
            scan_ids.append(scan_id)

        job = ScanJobRecord(
            id=job_id,
            mode=payload.mode.value,
            status=ScanJobStatus.PENDING.value,
            scan_ids=scan_ids,
            job_meta={"urls": urls},
        )
        self.session.add(job)
        await self.session.commit()
        await self.session.refresh(job)
        return job

    def _normalize_urls(self, urls: list[str]) -> list[str]:
        seen: set[str] = set()
        normalized: list[str] = []
        for raw in urls:
            url = raw.strip()
            if not url:
                continue
            try:
                clean = self.git_service.normalize_repo_url(url)
            except ValueError:
                continue
            if clean not in seen:
                seen.add(clean)
                normalized.append(clean)
        return normalized

    async def run_job(self, job_id: str) -> None:
        job = await self.session.get(ScanJobRecord, job_id)
        if not job:
            return

        job.status = ScanJobStatus.RUNNING.value
        await self.session.commit()

        scan_ids = list(job.scan_ids or [])
        limit = max(1, settings.batch_concurrency)
        semaphore = asyncio.Semaphore(limit)

        async def run_one(scan_id: str) -> None:
            # Each repo gets its own session — an AsyncSession is not safe to share
            # between concurrently running scans.
            async with semaphore, async_session() as session:
                record = await session.get(ScanRecord, scan_id)
                if not record:
                    return
                provider = (record.scan_meta or {}).get("provider")
                orch = ScanOrchestrator(session, token_service=self.token_service)
                await orch.run_scan(scan_id, provider=provider)

        await asyncio.gather(*(run_one(scan_id) for scan_id in scan_ids))

        result = await self.session.execute(
            select(ScanRecord.status).where(ScanRecord.id.in_(scan_ids))
        )
        statuses = list(result.scalars().all())
        failed = sum(1 for status in statuses if status == ScanStatus.FAILED.value)

        job.status = (
            ScanJobStatus.FAILED.value if failed == len(scan_ids) else ScanJobStatus.COMPLETED.value
        )
        job.completed_at = datetime.now(timezone.utc)
        job.job_meta = {
            **(job.job_meta or {}),
            "failed_repos": failed,
            "completed_repos": len(scan_ids) - failed,
        }
        await self.session.commit()

    async def list_jobs(self, limit: int = 50) -> list[JobSummary]:
        result = await self.session.execute(
            select(ScanJobRecord).order_by(ScanJobRecord.created_at.desc()).limit(limit)
        )
        return [await self._to_summary(job) for job in result.scalars().all()]

    async def get_job(self, job_id: str) -> JobDetail | None:
        job = await self.session.get(ScanJobRecord, job_id)
        if not job:
            return None
        return await self._to_detail(job)

    async def _to_summary(self, job: ScanJobRecord) -> JobSummary:
        scan_ids = list(job.scan_ids or [])
        completed = 0
        failed = 0

        if scan_ids:
            result = await self.session.execute(
                select(ScanRecord).where(ScanRecord.id.in_(scan_ids))
            )
            for record in result.scalars().all():
                if record.status == ScanStatus.COMPLETED.value:
                    completed += 1
                elif record.status == ScanStatus.FAILED.value:
                    failed += 1

        meta = job.job_meta or {}
        return JobSummary(
            id=job.id,
            mode=ScanJobMode(job.mode),
            status=ScanJobStatus(job.status),
            created_at=job.created_at.isoformat(),
            completed_at=job.completed_at.isoformat() if job.completed_at else None,
            total_repos=len(scan_ids),
            completed_repos=completed,
            failed_repos=failed,
            error=job.error,
        )

    async def _to_detail(self, job: ScanJobRecord) -> JobDetail:
        summary = await self._to_summary(job)
        repos: list[JobRepoSummary] = []
        scan_ids = list(job.scan_ids or [])

        if scan_ids:
            result = await self.session.execute(
                select(ScanRecord).where(ScanRecord.id.in_(scan_ids))
            )
            records = {r.id: r for r in result.scalars().all()}
            orch = ScanOrchestrator(self.session, token_service=self.token_service)
            for scan_id in scan_ids:
                record = records.get(scan_id)
                if not record:
                    continue
                scan_summary = await orch._to_summary(record)
                repos.append(
                    JobRepoSummary(
                        scan_id=record.id,
                        repo_url=record.repo_url,
                        status=ScanStatus(record.status),
                        finding_counts=scan_summary.finding_counts,
                        error=record.error,
                    )
                )

        return JobDetail(**summary.model_dump(), repos=repos)
