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
async def test_health(client):
    resp = await client.get("/health")
    assert resp.status_code == 200
    data = resp.json()
    assert data["status"] == "ok"
    assert data["app"] == "Bastion"


@pytest.mark.asyncio
async def test_list_tokens(client, monkeypatch):
    monkeypatch.setenv("SCA_GITLAB_TOKEN", "glpat-test")
    resp = await client.get("/api/tokens")
    assert resp.status_code == 200
    data = resp.json()
    gitlab = next(t for t in data if t["provider"] == "gitlab")
    assert gitlab["configured"] is True


@pytest.mark.asyncio
async def test_list_scanners(client):
    resp = await client.get("/api/scanners")
    assert resp.status_code == 200
    data = resp.json()
    assert len(data) >= 3
    names = {s["name"] for s in data}
    assert "gitleaks" in names
    assert "semgrep" in names
    assert all("available" in s and "label" in s for s in data)


@pytest.mark.asyncio
async def test_stats_overview_empty(client):
    resp = await client.get("/api/stats/overview")
    assert resp.status_code == 200
    data = resp.json()
    assert data["total_scans"] >= 0
    assert "findings_by_severity" in data
    assert len(data["activity"]) == 7
    assert all("date" in d and "scans" in d and "findings" in d for d in data["activity"])


@pytest.mark.asyncio
async def test_stats_overview_with_data(client):
    scan_id = f"stats-{uuid.uuid4()}"
    async with async_session() as session:
        scan = ScanRecord(
            id=scan_id,
            repo_url="https://gitlab.example.com/group/project",
            status=ScanStatus.COMPLETED.value,
            scan_meta={
                "files_indexed": 42,
                "duration_seconds": 12.5,
                "scanner_results": [],
            },
        )
        session.add(scan)
        session.add(
            FindingRecord(
                id=f"stats-finding-{uuid.uuid4()}",
                scan_id=scan_id,
                category="secret",
                severity="critical",
                confidence="confirmed",
                title="Test",
            )
        )
        await session.commit()

    resp = await client.get("/api/stats/overview")
    assert resp.status_code == 200
    data = resp.json()
    assert data["total_scans"] >= 1
    assert data["total_findings"] >= 1
    assert data["findings_by_severity"].get("critical", 0) >= 1


@pytest.mark.asyncio
async def test_scan_detail_includes_metadata(client):
    scan_id = f"meta-{uuid.uuid4()}"
    async with async_session() as session:
        scan = ScanRecord(
            id=scan_id,
            repo_url="https://gitlab.example.com/group/project",
            status=ScanStatus.COMPLETED.value,
            scan_meta={
                "files_indexed": 100,
                "duration_seconds": 8.2,
                "scanner_results": [
                    {
                        "name": "gitleaks",
                        "label": "Gitleaks",
                        "ran": True,
                        "finding_count": 2,
                        "skipped_reason": None,
                    }
                ],
            },
        )
        session.add(scan)
        await session.commit()

    resp = await client.get(f"/api/scans/{scan_id}")
    assert resp.status_code == 200
    data = resp.json()
    assert data["files_indexed"] == 100
    assert data["duration_seconds"] == 8.2
    assert len(data["scanner_results"]) == 1
    assert data["scanner_results"][0]["finding_count"] == 2
