from datetime import datetime, timedelta, timezone

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from backend.app.db.models import FindingRecord, ScanRecord
from backend.app.models.finding import ActivityDay, StatsOverview


def _as_utc(dt: datetime) -> datetime:
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt


async def get_stats_overview(session: AsyncSession, days: int = 7) -> StatsOverview:
    result = await session.execute(select(ScanRecord).order_by(ScanRecord.created_at.desc()))
    scans = list(result.scalars().all())

    findings_result = await session.execute(
        select(FindingRecord).where(FindingRecord.is_false_positive.is_(False))
    )
    findings = list(findings_result.scalars().all())

    by_severity: dict[str, int] = {}
    for f in findings:
        by_severity[f.severity] = by_severity.get(f.severity, 0) + 1

    now = datetime.now(timezone.utc)
    cutoff = (now - timedelta(days=days - 1)).replace(hour=0, minute=0, second=0, microsecond=0)
    activity_map: dict[str, ActivityDay] = {}
    for i in range(days):
        day = (now - timedelta(days=days - 1 - i)).date().isoformat()
        activity_map[day] = ActivityDay(date=day, scans=0, findings=0)

    scans_in_window = [s for s in scans if _as_utc(s.created_at) >= cutoff]
    scan_ids_in_window = {s.id for s in scans_in_window}

    for scan in scans_in_window:
        day_key = _as_utc(scan.created_at).date().isoformat()
        if day_key in activity_map:
            activity_map[day_key].scans += 1

    scan_by_id = {s.id: s for s in scans}
    for finding in findings:
        if finding.scan_id not in scan_ids_in_window:
            continue
        scan = scan_by_id.get(finding.scan_id)
        if not scan:
            continue
        day_key = _as_utc(scan.created_at).date().isoformat()
        if day_key in activity_map:
            activity_map[day_key].findings += 1

    return StatsOverview(
        total_scans=len(scans),
        completed_scans=sum(1 for s in scans if s.status == "completed"),
        failed_scans=sum(1 for s in scans if s.status == "failed"),
        total_findings=len(findings),
        findings_by_severity=by_severity,
        activity=list(activity_map.values()),
    )
