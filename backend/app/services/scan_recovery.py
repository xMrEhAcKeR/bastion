"""Mark scans that were in progress when the server stopped."""

from datetime import datetime, timezone

from sqlalchemy import select

from backend.app.db.models import ScanRecord
from backend.app.db.session import async_session
from backend.app.models.finding import ScanStatus

IN_PROGRESS = {
    ScanStatus.PENDING.value,
    ScanStatus.CLONING.value,
    ScanStatus.INDEXING.value,
    ScanStatus.SCANNING.value,
    ScanStatus.NORMALIZING.value,
    ScanStatus.AI_REVIEWING.value,
}


async def recover_interrupted_scans() -> int:
    """Fail orphaned scans so the UI does not hang after a dev-server reload."""
    async with async_session() as session:
        result = await session.execute(
            select(ScanRecord).where(ScanRecord.status.in_(IN_PROGRESS))
        )
        records = list(result.scalars().all())
        if not records:
            return 0

        now = datetime.now(timezone.utc)
        for record in records:
            record.status = ScanStatus.FAILED.value
            record.error = (
                "Scan interrupted by server restart. "
                "Restart the backend with a stable process (make dev) and run a new scan."
            )
            record.completed_at = now
            log = list(record.progress_log or [])
            log.append("Scan interrupted — server restarted during pipeline")
            record.progress_log = log[-100:]

        await session.commit()
        return len(records)
