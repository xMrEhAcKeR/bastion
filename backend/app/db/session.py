from collections.abc import AsyncGenerator

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from backend.app.config import settings
from backend.app.db.models import Base

engine = create_async_engine(settings.database_url, echo=settings.debug)
async_session = async_sessionmaker(engine, class_=AsyncSession, expire_on_commit=False)


def _migrate_scans_table(sync_conn) -> None:
    rows = sync_conn.execute(text("PRAGMA table_info(scans)")).fetchall()
    columns = {row[1] for row in rows}
    if rows and "scan_meta" not in columns:
        sync_conn.execute(text("ALTER TABLE scans ADD COLUMN scan_meta JSON DEFAULT '{}'"))


def _migrate_findings_table(sync_conn) -> None:
    rows = sync_conn.execute(text("PRAGMA table_info(findings)")).fetchall()
    columns = {row[1] for row in rows}
    if not rows:
        return
    if "original_severity" not in columns:
        sync_conn.execute(text("ALTER TABLE findings ADD COLUMN original_severity VARCHAR(16)"))
    if "ai_triage" not in columns:
        sync_conn.execute(text("ALTER TABLE findings ADD COLUMN ai_triage JSON"))
    if "ai_verdict_accepted" not in columns:
        sync_conn.execute(text("ALTER TABLE findings ADD COLUMN ai_verdict_accepted BOOLEAN"))


async def init_db() -> None:
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
        await conn.run_sync(_migrate_scans_table)
        await conn.run_sync(_migrate_findings_table)


async def get_session() -> AsyncGenerator[AsyncSession, None]:
    async with async_session() as session:
        yield session
