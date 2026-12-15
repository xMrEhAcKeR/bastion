import shutil

from sqlalchemy import delete, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from backend.app.config import settings
from backend.app.db.models import FindingRecord, ScanJobRecord, ScanRecord
from backend.app.models.finding import ScanStatus


IN_PROGRESS_STATUSES = {
    ScanStatus.PENDING.value,
    ScanStatus.CLONING.value,
    ScanStatus.INDEXING.value,
    ScanStatus.SCANNING.value,
    ScanStatus.NORMALIZING.value,
    ScanStatus.AI_REVIEWING.value,
}


async def clear_scan_database(session: AsyncSession, *, scans_running: bool = False) -> dict:
    """Delete all scans, findings, and cloned repositories."""
    if scans_running:
        raise ValueError("Cannot clear the database while a scan is running. Wait for it to finish.")

    in_progress = await session.scalar(
        select(func.count())
        .select_from(ScanRecord)
        .where(ScanRecord.status.in_(IN_PROGRESS_STATUSES))
    )
    if in_progress and in_progress > 0:
        raise ValueError("Cannot clear the database while a scan is in progress.")

    findings_deleted = await session.scalar(select(func.count()).select_from(FindingRecord)) or 0
    scans_deleted = await session.scalar(select(func.count()).select_from(ScanRecord)) or 0

    await session.execute(delete(FindingRecord))
    await session.execute(delete(ScanRecord))
    await session.execute(delete(ScanJobRecord))
    await session.commit()

    clones_cleared = 0
    if settings.clone_dir.is_dir():
        for path in settings.clone_dir.iterdir():
            if path.is_dir():
                shutil.rmtree(path, ignore_errors=True)
                clones_cleared += 1

    return {
        "scans_deleted": scans_deleted,
        "findings_deleted": findings_deleted,
        "clones_cleared": clones_cleared,
        "message": f"Cleared {scans_deleted} scan(s) and {findings_deleted} finding(s)",
    }
