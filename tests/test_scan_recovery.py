import uuid

import pytest

from backend.app.db.models import ScanRecord
from backend.app.db.session import async_session, init_db
from backend.app.models.finding import ScanStatus
from backend.app.services.scan_recovery import recover_interrupted_scans


@pytest.mark.asyncio
async def test_recovers_interrupted_scans():
    await init_db()
    scan_id = f"recover-{uuid.uuid4()}"
    async with async_session() as session:
        session.add(
            ScanRecord(
                id=scan_id,
                repo_url="https://gitlab.example.com/group/project",
                status=ScanStatus.SCANNING.value,
                progress_step="sast",
                progress_log=["Running SAST..."],
            )
        )
        await session.commit()

    await recover_interrupted_scans()

    async with async_session() as session:
        record = await session.get(ScanRecord, scan_id)
        assert record is not None
        assert record.status == ScanStatus.FAILED.value
        assert record.error
        assert "interrupted" in record.error.lower()


@pytest.mark.asyncio
async def test_skips_completed_scans():
    await init_db()
    scan_id = f"done-{uuid.uuid4()}"
    async with async_session() as session:
        session.add(
            ScanRecord(
                id=scan_id,
                repo_url="https://gitlab.example.com/group/project",
                status=ScanStatus.COMPLETED.value,
                progress_step="done",
            )
        )
        await session.commit()

    count = await recover_interrupted_scans()
    assert count == 0

    async with async_session() as session:
        record = await session.get(ScanRecord, scan_id)
        assert record.status == ScanStatus.COMPLETED.value
