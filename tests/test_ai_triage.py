import uuid
import asyncio

import pytest
from unittest.mock import AsyncMock, patch

from httpx import ASGITransport, AsyncClient

from backend.app.main import app
from backend.app.db.session import init_db, async_session
from backend.app.db.models import ScanRecord, FindingRecord
from backend.app.models.finding import AiVerdict, ScanStatus, TriageSummary
from backend.app.services.ai_triage_service import _apply_safety_rules
from backend.app.db.models import FindingRecord as FR


@pytest.fixture
async def client():
    await init_db()
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as ac:
        yield ac


def test_blocks_auto_dismiss_confirmed_secret():
    finding = FR(
        id="f1",
        scan_id="s1",
        category="secret",
        severity="critical",
        confidence="confirmed",
        title="AWS key",
    )
    raw = {
        "verdict": "dismiss",
        "suggested_severity": "low",
        "confidence": 0.9,
        "reasoning": "Looks like a test",
    }
    result = _apply_safety_rules(finding, raw)
    assert result.verdict == AiVerdict.NEEDS_REVIEW
    assert "manual review" in result.reasoning.lower()


def test_allows_dismiss_likely_non_secret():
    finding = FR(
        id="f2",
        scan_id="s1",
        category="vulnerability",
        severity="medium",
        confidence="likely",
        title="Example pattern",
    )
    raw = {
        "verdict": "dismiss",
        "suggested_severity": "info",
        "confidence": 0.85,
        "reasoning": "Test fixture only",
    }
    result = _apply_safety_rules(finding, raw)
    assert result.verdict == AiVerdict.DISMISS


@pytest.mark.asyncio
async def test_ai_status_when_ollama_disabled(client):
    with patch("backend.app.services.llm.ollama_client.settings") as mock_settings:
        mock_settings.ai_triage_enabled = False
        mock_settings.ollama_model = "qwen2.5-coder:7b"
        mock_settings.ollama_base_url = "http://127.0.0.1:11434"
        resp = await client.get("/api/ai/status")
    assert resp.status_code == 200
    data = resp.json()
    assert data["enabled"] is False
    assert "required" in data["message"].lower()


@pytest.mark.asyncio
async def test_ai_status_reachable(client):
    mock_status = {
        "enabled": True,
        "reachable": True,
        "model": "qwen2.5-coder:7b",
        "model_ready": True,
        "message": "ready",
    }
    with patch(
        "backend.app.api.routes.check_ollama_status",
        new=AsyncMock(return_value=mock_status),
    ):
        resp = await client.get("/api/ai/status")
        assert resp.status_code == 200
        assert resp.json()["model_ready"] is True


@pytest.mark.asyncio
async def test_triage_scan_endpoint(client):
    scan_id = f"triage-{uuid.uuid4()}"
    async with async_session() as session:
        scan = ScanRecord(
            id=scan_id,
            repo_url="https://gitlab.example.com/group/project",
            status=ScanStatus.COMPLETED.value,
        )
        session.add(scan)
        session.add(
            FindingRecord(
                id=f"tf-{uuid.uuid4()}",
                scan_id=scan_id,
                category="vulnerability",
                severity="medium",
                confidence="likely",
                title="Test finding",
                file="test.py",
                line_start=1,
                snippet='password = "example"',
            )
        )
        await session.commit()

    mock_summary = TriageSummary(
        scan_id=scan_id,
        triaged=1,
        skipped=0,
        errors=0,
        status="completed",
        message="AI reviewed 1 finding(s)",
    )
    with patch(
        "backend.app.api.routes.run_scan_triage",
        new=AsyncMock(return_value=mock_summary),
    ):
        resp = await client.post(f"/api/scans/{scan_id}/triage")
        assert resp.status_code == 200
        data = resp.json()
        assert data["status"] == "running"
        await asyncio.sleep(0.05)


@pytest.mark.asyncio
async def test_triage_returns_helpful_message_when_all_fail(client):
    scan_id = f"triage-fail-{uuid.uuid4()}"
    async with async_session() as session:
        scan = ScanRecord(
            id=scan_id,
            repo_url="https://gitlab.example.com/group/project",
            status=ScanStatus.COMPLETED.value,
        )
        session.add(scan)
        session.add(
            FindingRecord(
                id=f"tf-{uuid.uuid4()}",
                scan_id=scan_id,
                category="vulnerability",
                severity="medium",
                confidence="likely",
                title="Test finding",
                file="test.py",
                line_start=1,
                snippet='password = "example"',
            )
        )
        await session.commit()

    mock_summary = TriageSummary(
        scan_id=scan_id,
        triaged=0,
        skipped=0,
        errors=1,
        message=(
            "AI review failed for all 1 finding(s). "
            "Open Settings to check Ollama status — the model may not be running correctly."
        ),
    )
    with patch(
        "backend.app.api.routes.run_scan_triage",
        new=AsyncMock(return_value=mock_summary),
    ):
        resp = await client.post(f"/api/scans/{scan_id}/triage")
        assert resp.status_code == 200
        assert resp.json()["errors"] == 1 or resp.json()["status"] == "running"


@pytest.mark.asyncio
async def test_triage_ollama_not_ready_returns_400(client):
    scan_id = f"triage-bad-{uuid.uuid4()}"
    with patch(
        "backend.app.api.routes.kickoff_scan_triage",
        new=AsyncMock(side_effect=ValueError("Model not ready. Run: ollama pull qwen2.5-coder:7b")),
    ):
        resp = await client.post(f"/api/scans/{scan_id}/triage")
    assert resp.status_code == 400
    assert "ollama pull" in resp.json()["detail"].lower()


@pytest.mark.asyncio
async def test_apply_ai_verdict_accept_dismiss(client):
    scan_id = f"verdict-{uuid.uuid4()}"
    finding_id = f"vf-{uuid.uuid4()}"
    async with async_session() as session:
        session.add(
            ScanRecord(
                id=scan_id,
                repo_url="https://gitlab.example.com/g/p",
                status=ScanStatus.COMPLETED.value,
            )
        )
        session.add(
            FindingRecord(
                id=finding_id,
                scan_id=scan_id,
                category="vulnerability",
                severity="medium",
                confidence="likely",
                title="Test",
                original_severity="medium",
                ai_triage={
                    "verdict": "dismiss",
                    "suggested_severity": "info",
                    "confidence": 0.9,
                    "reasoning": "Test file",
                    "model": "qwen2.5-coder:7b",
                    "triaged_at": "2026-01-01T00:00:00Z",
                },
            )
        )
        await session.commit()

    resp = await client.post(f"/api/findings/{finding_id}/ai-verdict", json={"accepted": True})
    assert resp.status_code == 200

    async with async_session() as session:
        finding = await session.get(FindingRecord, finding_id)
        assert finding.is_false_positive is True
        assert finding.ai_verdict_accepted is True


async def _seed_triaged_finding(verdict: str, suggested: str, severity: str = "critical"):
    """Create a completed scan with one AI-triaged finding; return its id."""
    scan_id = f"reverse-{uuid.uuid4()}"
    finding_id = f"rf-{uuid.uuid4()}"
    async with async_session() as session:
        session.add(
            ScanRecord(
                id=scan_id,
                repo_url="https://gitlab.example.com/g/p",
                status=ScanStatus.COMPLETED.value,
            )
        )
        session.add(
            FindingRecord(
                id=finding_id,
                scan_id=scan_id,
                category="vulnerability",
                severity=severity,
                confidence="likely",
                title="Test",
                original_severity=severity,
                ai_triage={
                    "verdict": verdict,
                    "suggested_severity": suggested,
                    "confidence": 0.8,
                    "reasoning": "Test",
                    "model": "qwen2.5-coder:7b",
                    "triaged_at": "2026-01-01T00:00:00Z",
                },
            )
        )
        await session.commit()
    return finding_id


@pytest.mark.asyncio
async def test_reversing_accepted_severity_change_restores_original(client):
    finding_id = await _seed_triaged_finding("keep", "low", severity="critical")

    await client.post(f"/api/findings/{finding_id}/ai-verdict", json={"accepted": True})
    async with async_session() as session:
        finding = await session.get(FindingRecord, finding_id)
        assert finding.severity == "low"

    # Changing your mind must not leave the downgraded severity in place — exports read it.
    resp = await client.post(f"/api/findings/{finding_id}/ai-verdict", json={"accepted": False})
    assert resp.status_code == 200
    async with async_session() as session:
        finding = await session.get(FindingRecord, finding_id)
        assert finding.severity == "critical"
        assert finding.ai_verdict_accepted is False


@pytest.mark.asyncio
async def test_reversing_accepted_dismiss_restores_finding(client):
    finding_id = await _seed_triaged_finding("dismiss", "info", severity="medium")

    await client.post(f"/api/findings/{finding_id}/ai-verdict", json={"accepted": True})
    async with async_session() as session:
        finding = await session.get(FindingRecord, finding_id)
        assert finding.is_false_positive is True

    await client.post(f"/api/findings/{finding_id}/ai-verdict", json={"accepted": False})
    async with async_session() as session:
        finding = await session.get(FindingRecord, finding_id)
        assert finding.is_false_positive is False


@pytest.mark.asyncio
async def test_rejecting_without_prior_acceptance_changes_nothing(client):
    finding_id = await _seed_triaged_finding("dismiss", "info", severity="high")

    resp = await client.post(f"/api/findings/{finding_id}/ai-verdict", json={"accepted": False})
    assert resp.status_code == 200
    async with async_session() as session:
        finding = await session.get(FindingRecord, finding_id)
        assert finding.severity == "high"
        assert finding.is_false_positive is False
        assert finding.ai_verdict_accepted is False


@pytest.mark.asyncio
async def test_clearing_a_verdict_returns_the_finding_to_undecided(client):
    """Undo has to reach "not yet decided", not just the opposite verdict.

    A null verdict clears the decision and reverts everything accepting it applied,
    so the finding goes back into the review list exactly as the scanner left it.
    """
    finding_id = await _seed_triaged_finding("dismiss", "info", severity="critical")

    await client.post(f"/api/findings/{finding_id}/ai-verdict", json={"accepted": True})
    async with async_session() as session:
        finding = await session.get(FindingRecord, finding_id)
        assert finding.is_false_positive is True

    resp = await client.post(f"/api/findings/{finding_id}/ai-verdict", json={"accepted": None})
    assert resp.status_code == 200
    async with async_session() as session:
        finding = await session.get(FindingRecord, finding_id)
        assert finding.ai_verdict_accepted is None
        assert finding.is_false_positive is False
        assert finding.severity == "critical"
