import uuid

import pytest
from httpx import ASGITransport, AsyncClient

from backend.app.main import app
from backend.app.db.session import init_db, async_session
from backend.app.db.models import ScanRecord, FindingRecord
from backend.app.models.finding import ScanStatus


@pytest.fixture
async def client():
    await init_db()
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as ac:
        yield ac


@pytest.mark.asyncio
async def test_clear_database(client):
    scan_id = f"clear-{uuid.uuid4()}"
    async with async_session() as session:
        session.add(
            ScanRecord(
                id=scan_id,
                repo_url="https://gitlab.example.com/group/project",
                status=ScanStatus.COMPLETED.value,
            )
        )
        session.add(
            FindingRecord(
                id=f"f-{uuid.uuid4()}",
                scan_id=scan_id,
                category="secret",
                severity="high",
                confidence="likely",
                title="Test",
            )
        )
        await session.commit()

    resp = await client.post("/api/database/clear")
    assert resp.status_code == 200
    data = resp.json()
    assert data["scans_deleted"] >= 1
    assert data["findings_deleted"] >= 1

    list_resp = await client.get("/api/scans")
    assert list_resp.status_code == 200
    assert list_resp.json() == []


@pytest.mark.asyncio
async def test_clear_database_blocks_in_progress_scan(client):
    scan_id = f"running-{uuid.uuid4()}"
    async with async_session() as session:
        session.add(
            ScanRecord(
                id=scan_id,
                repo_url="https://gitlab.example.com/group/project",
                status=ScanStatus.SCANNING.value,
            )
        )
        await session.commit()

    resp = await client.post("/api/database/clear")
    assert resp.status_code == 400
    assert "in progress" in resp.json()["detail"].lower()
