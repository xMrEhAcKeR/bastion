import asyncio
import uuid

import pytest

from backend.app.db.models import ScanJobRecord, ScanRecord
from backend.app.db.session import async_session, init_db
from backend.app.models.finding import JobCreate, ScanJobMode, ScanJobStatus, ScanStatus
from backend.app.services import job_orchestrator as job_module
from backend.app.services.job_orchestrator import JobOrchestrator

GITLAB = "https://gitlab.example.com/group"


@pytest.fixture
async def ready_db(monkeypatch):
    await init_db()
    monkeypatch.setattr(job_module, "ensure_ai_ready", _noop)
    yield


async def _noop() -> None:
    return None


async def _create_job(urls: list[str]) -> ScanJobRecord:
    async with async_session() as session:
        orch = JobOrchestrator(session)
        return await orch.create_job(JobCreate(mode=ScanJobMode.BATCH, urls=urls))


@pytest.mark.asyncio
async def test_create_job_normalizes_and_dedupes_urls(ready_db):
    job = await _create_job(
        [
            f"{GITLAB}/alpha",
            f"{GITLAB}/alpha.git",
            "  ",
            "https://github.com/other/repo",
            f"{GITLAB}/beta/-/tree/main",
        ]
    )
    assert len(job.scan_ids) == 2
    assert job.job_meta["urls"] == [f"{GITLAB}/alpha", f"{GITLAB}/beta"]


@pytest.mark.asyncio
async def test_create_job_rejects_all_invalid_urls(ready_db):
    async with async_session() as session:
        orch = JobOrchestrator(session)
        with pytest.raises(ValueError):
            await orch.create_job(
                JobCreate(mode=ScanJobMode.BATCH, urls=["https://github.com/other/repo"])
            )


@pytest.mark.asyncio
async def test_run_job_honours_batch_concurrency(ready_db, monkeypatch):
    monkeypatch.setattr(job_module.settings, "batch_concurrency", 2)

    active = 0
    peak = 0

    async def fake_run_scan(self, scan_id, provider=None):
        nonlocal active, peak
        active += 1
        peak = max(peak, active)
        await asyncio.sleep(0.05)
        record = await self.session.get(ScanRecord, scan_id)
        record.status = ScanStatus.COMPLETED.value
        await self.session.commit()
        active -= 1

    monkeypatch.setattr(job_module.ScanOrchestrator, "run_scan", fake_run_scan)

    job = await _create_job([f"{GITLAB}/repo-{uuid.uuid4().hex[:8]}" for _ in range(5)])

    async with async_session() as session:
        await JobOrchestrator(session).run_job(job.id)

    assert peak == 2
    async with async_session() as session:
        updated = await session.get(ScanJobRecord, job.id)
        assert updated.status == ScanJobStatus.COMPLETED.value
        assert updated.job_meta["completed_repos"] == 5
        assert updated.job_meta["failed_repos"] == 0


@pytest.mark.asyncio
async def test_run_job_fails_when_every_repo_fails(ready_db, monkeypatch):
    async def fake_run_scan(self, scan_id, provider=None):
        record = await self.session.get(ScanRecord, scan_id)
        record.status = ScanStatus.FAILED.value
        record.error = "clone failed"
        await self.session.commit()

    monkeypatch.setattr(job_module.ScanOrchestrator, "run_scan", fake_run_scan)

    job = await _create_job([f"{GITLAB}/repo-{uuid.uuid4().hex[:8]}" for _ in range(2)])

    async with async_session() as session:
        await JobOrchestrator(session).run_job(job.id)
        detail = await JobOrchestrator(session).get_job(job.id)

    assert detail.status == ScanJobStatus.FAILED
    assert detail.failed_repos == 2
    assert all(repo.error == "clone failed" for repo in detail.repos)
