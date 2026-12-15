import asyncio
import json
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, WebSocket, WebSocketDisconnect
from sqlalchemy.ext.asyncio import AsyncSession

from backend.app.db.session import get_session
from backend.app.models.finding import (
    FalsePositiveRequest,
    ScanCreate,
    ScanDetail,
    ScanProgressEvent,
    ScanStatus,
    ScanSummary,
    ScannerStatus,
    StatsOverview,
    TokenStatus,
    TokenProvider,
    AiStatus,
    AiVerdictRequest,
    TriageSummary,
    DatabaseClearResult,
    JobCreate,
    JobDetail,
    JobSummary,
)
from backend.app.services.ai_triage_service import apply_ai_verdict, kickoff_scan_triage, run_scan_triage
from backend.app.services.database_service import clear_scan_database
from backend.app.services.export_service import export_json, export_sarif
from backend.app.services.git_service import GitService
from backend.app.services.job_orchestrator import JobOrchestrator
from backend.app.services.llm.ollama_client import OllamaError, check_ollama_status, ensure_ai_ready
from backend.app.services.scan_orchestrator import ScanOrchestrator
from backend.app.services.scanner_registry import list_scanner_status
from backend.app.services.stats_service import get_stats_overview
from backend.app.services.token_service import TokenService

router = APIRouter(prefix="/api", tags=["scans"])

token_service = TokenService()
_running_tasks: dict[str, asyncio.Task] = {}
_triage_tasks: dict[str, asyncio.Task] = {}
_job_tasks: dict[str, asyncio.Task] = {}


def get_orchestrator(session: AsyncSession = Depends(get_session)) -> ScanOrchestrator:
    return ScanOrchestrator(session, token_service=token_service)


@router.post("/scans", response_model=ScanSummary)
async def create_scan(
    payload: ScanCreate,
    session: AsyncSession = Depends(get_session),
):
    try:
        await ensure_ai_ready()
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    git_svc = GitService(token_service)
    try:
        normalized_url = git_svc.normalize_repo_url(payload.repo_url)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    provider = payload.provider or git_svc.detect_provider(normalized_url)
    scan_payload = ScanCreate(
        repo_url=normalized_url,
        branch=payload.branch,
        provider=provider,
    )

    orchestrator = ScanOrchestrator(session, token_service=token_service)
    record = await orchestrator.create_scan(scan_payload)

    async def run():
        from backend.app.db.session import async_session

        async with async_session() as bg_session:
            orch = ScanOrchestrator(bg_session, token_service=token_service)
            await orch.run_scan(record.id, provider=provider)

    task = asyncio.create_task(run())
    _running_tasks[record.id] = task
    task.add_done_callback(lambda t: _running_tasks.pop(record.id, None))

    return await orchestrator._to_summary(record)


@router.post("/jobs", response_model=JobSummary)
async def create_job(
    payload: JobCreate,
    session: AsyncSession = Depends(get_session),
):
    job_orch = JobOrchestrator(session, token_service=token_service)
    try:
        job = await job_orch.create_job(payload)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    async def run() -> None:
        from backend.app.db.session import async_session

        async with async_session() as bg_session:
            orch = JobOrchestrator(bg_session, token_service=token_service)
            await orch.run_job(job.id)

    task = asyncio.create_task(run())
    _job_tasks[job.id] = task
    task.add_done_callback(lambda t: _job_tasks.pop(job.id, None))

    return await job_orch._to_summary(job)


@router.get("/jobs", response_model=list[JobSummary])
async def list_jobs(session: AsyncSession = Depends(get_session)):
    return await JobOrchestrator(session, token_service=token_service).list_jobs()


@router.get("/jobs/{job_id}", response_model=JobDetail)
async def get_job(
    job_id: str,
    session: AsyncSession = Depends(get_session),
):
    job_orch = JobOrchestrator(session, token_service=token_service)
    job = await job_orch.get_job(job_id)
    if not job:
        raise HTTPException(status_code=404, detail="Job not found")
    return job


@router.get("/scans", response_model=list[ScanSummary])
async def list_scans(orchestrator: ScanOrchestrator = Depends(get_orchestrator)):
    return await orchestrator.list_scans()


@router.get("/scans/{scan_id}", response_model=ScanDetail)
async def get_scan(scan_id: str, orchestrator: ScanOrchestrator = Depends(get_orchestrator)):
    scan = await orchestrator.get_scan(scan_id)
    if not scan:
        raise HTTPException(status_code=404, detail="Scan not found")
    return scan


@router.get("/scans/{scan_id}/export/json")
async def export_scan_json(scan_id: str, orchestrator: ScanOrchestrator = Depends(get_orchestrator)):
    scan = await orchestrator.get_scan(scan_id)
    if not scan:
        raise HTTPException(status_code=404, detail="Scan not found")
    return export_json(scan)


@router.get("/scans/{scan_id}/export/sarif")
async def export_scan_sarif(scan_id: str, orchestrator: ScanOrchestrator = Depends(get_orchestrator)):
    scan = await orchestrator.get_scan(scan_id)
    if not scan:
        raise HTTPException(status_code=404, detail="Scan not found")
    return export_sarif(scan)


@router.post("/findings/false-positive")
async def mark_false_positive(
    payload: FalsePositiveRequest,
    orchestrator: ScanOrchestrator = Depends(get_orchestrator),
):
    ok = await orchestrator.mark_false_positive(payload.finding_id, payload.is_false_positive)
    if not ok:
        raise HTTPException(status_code=404, detail="Finding not found")
    return {"ok": True}


@router.get("/tokens", response_model=list[TokenStatus])
async def list_tokens():
    return [
        TokenStatus(provider=TokenProvider(t["provider"]), configured=t["configured"])
        for t in token_service.list_status()
    ]


@router.get("/scanners", response_model=list[ScannerStatus])
async def list_scanners():
    scanners = await list_scanner_status()
    return [ScannerStatus(**s) for s in scanners]


@router.get("/stats/overview", response_model=StatsOverview)
async def stats_overview(session: AsyncSession = Depends(get_session)):
    return await get_stats_overview(session)


@router.get("/ai/status", response_model=AiStatus)
async def ai_status():
    return AiStatus(**await check_ollama_status())


@router.post("/scans/{scan_id}/triage", response_model=TriageSummary)
async def triage_scan(
    scan_id: str,
    session: AsyncSession = Depends(get_session),
):
    try:
        kickoff = await kickoff_scan_triage(session, scan_id)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except OllamaError as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc

    if kickoff.status != "running":
        return kickoff

    existing = _triage_tasks.get(scan_id)
    if existing and not existing.done():
        return kickoff

    async def run() -> None:
        from backend.app.db.session import async_session

        async with async_session() as bg_session:
            git_svc = GitService(token_service)
            try:
                await run_scan_triage(bg_session, scan_id, git_svc)
            except Exception:
                pass

    task = asyncio.create_task(run())
    _triage_tasks[scan_id] = task
    task.add_done_callback(lambda t: _triage_tasks.pop(scan_id, None))
    return kickoff


@router.post("/findings/{finding_id}/ai-verdict")
async def accept_ai_verdict(
    finding_id: str,
    payload: AiVerdictRequest,
    session: AsyncSession = Depends(get_session),
):
    ok = await apply_ai_verdict(session, finding_id, payload.accepted)
    if not ok:
        raise HTTPException(status_code=404, detail="Finding not found or not AI-triaged")
    return {"ok": True}


@router.post("/database/clear", response_model=DatabaseClearResult)
async def clear_database(session: AsyncSession = Depends(get_session)):
    scans_running = any(not task.done() for task in _running_tasks.values())
    triage_running = any(not task.done() for task in _triage_tasks.values())
    jobs_running = any(not task.done() for task in _job_tasks.values())
    try:
        return await clear_scan_database(
            session,
            scans_running=scans_running or triage_running or jobs_running,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@router.websocket("/ws/scans/{scan_id}")
async def scan_progress_ws(websocket: WebSocket, scan_id: str):
    await websocket.accept()
    from backend.app.db.session import async_session

    async with async_session() as session:
        orchestrator = ScanOrchestrator(session, token_service=token_service)

        async def on_progress(status: ScanStatus, step: str, message: str):
            event = ScanProgressEvent(
                scan_id=scan_id,
                status=status,
                step=step,
                message=message,
                timestamp=datetime.now(timezone.utc).isoformat(),
            )
            await websocket.send_text(event.model_dump_json())

        orchestrator.subscribe(scan_id, on_progress)

        scan = await orchestrator.get_scan(scan_id)
        if scan:
            await websocket.send_text(
                json.dumps(
                    {
                        "scan_id": scan_id,
                        "status": scan.status.value,
                        "step": scan.progress_step,
                        "message": scan.progress_log[-1] if scan.progress_log else "Connected",
                        "timestamp": datetime.now(timezone.utc).isoformat(),
                    }
                )
            )

        try:
            while True:
                data = await websocket.receive_text()
                if data == "ping":
                    await websocket.send_text('{"type":"pong"}')
        except WebSocketDisconnect:
            orchestrator.unsubscribe_all(scan_id)
