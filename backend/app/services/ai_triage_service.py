import shutil
from datetime import datetime, timezone
from pathlib import Path

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from backend.app.config import settings
from backend.app.db.models import FindingRecord, ScanRecord
from backend.app.models.finding import AiTriageResult, AiVerdict, Severity, TriageSummary
from backend.app.services.context_builder import build_finding_prompt, build_repo_map
from backend.app.services.git_service import GitService
from backend.app.services.llm.ollama_client import OllamaError, chat_json, check_ollama_status

SYSTEM_PROMPT = (
    "You are a security triage assistant for Bastion, a local code scanner. "
    "You receive a repository map (directory tree, stack, README) plus finding location "
    "and redacted code context. Map each finding to the repo structure before triaging. "
    "Analyze findings conservatively. Output JSON only. Never echo secret values."
)

MAX_FINDINGS_PER_RUN = 50


def _write_ai_meta(
    scan: ScanRecord,
    *,
    status: str,
    triaged: int,
    errors: int,
    total: int,
    message: str,
) -> None:
    meta = dict(scan.scan_meta or {})
    meta["ai_triage"] = {
        "status": status,
        "triaged": triaged,
        "errors": errors,
        "total": total,
        "message": message,
        "last_run": datetime.now(timezone.utc).isoformat(),
        "model": settings.ollama_model,
    }
    scan.scan_meta = meta


async def kickoff_scan_triage(
    session: AsyncSession,
    scan_id: str,
) -> TriageSummary:
    """Validate a triage request and return an immediate running/completed summary."""
    status = await check_ollama_status()
    if not status["enabled"]:
        raise ValueError(status["message"])
    if not status["reachable"] or not status["model_ready"]:
        raise ValueError(status["message"])

    scan = await session.get(ScanRecord, scan_id)
    if not scan:
        raise ValueError("Scan not found")
    if scan.status != "completed":
        raise ValueError("AI triage requires a completed scan")

    result = await session.execute(
        select(FindingRecord).where(
            FindingRecord.scan_id == scan_id,
            FindingRecord.is_false_positive.is_(False),
        )
    )
    findings = list(result.scalars().all())
    pending = [f for f in findings if not f.ai_triage][:MAX_FINDINGS_PER_RUN]

    if not pending:
        return TriageSummary(
            scan_id=scan_id,
            triaged=0,
            skipped=0,
            errors=0,
            status="completed",
            message="No findings pending AI review",
        )

    existing = (scan.scan_meta or {}).get("ai_triage") or {}
    if existing.get("status") == "running":
        return TriageSummary(
            scan_id=scan_id,
            triaged=int(existing.get("triaged", 0)),
            skipped=len(findings) - len(pending),
            errors=int(existing.get("errors", 0)),
            status="running",
            pending=len(pending),
            total=int(existing.get("total", len(pending))),
            message=existing.get("message") or "AI review in progress",
        )

    _write_ai_meta(
        scan,
        status="running",
        triaged=0,
        errors=0,
        total=len(pending),
        message=f"Reviewing {len(pending)} finding(s) locally…",
    )
    await session.commit()

    return TriageSummary(
        scan_id=scan_id,
        triaged=0,
        skipped=len(findings) - len(pending),
        errors=0,
        status="running",
        pending=len(pending),
        total=len(pending),
        message=f"Reviewing {len(pending)} finding(s) locally…",
    )


def _apply_safety_rules(finding: FindingRecord, raw: dict) -> AiTriageResult:
    verdict_str = str(raw.get("verdict", "needs_review")).lower()
    try:
        verdict = AiVerdict(verdict_str)
    except ValueError:
        verdict = AiVerdict.NEEDS_REVIEW

    sev_str = str(raw.get("suggested_severity", finding.severity)).lower()
    try:
        suggested = Severity(sev_str)
    except ValueError:
        suggested = Severity(finding.severity)

    confidence = float(raw.get("confidence", 0.5))
    confidence = max(0.0, min(1.0, confidence))
    reasoning = str(raw.get("reasoning", ""))[:500]

    if (
        verdict == AiVerdict.DISMISS
        and finding.category == "secret"
        and finding.confidence == "confirmed"
    ):
        verdict = AiVerdict.NEEDS_REVIEW
        reasoning = (
            "Auto-dismiss blocked for confirmed secrets — manual review required. "
            + reasoning
        )[:500]

    return AiTriageResult(
        verdict=verdict,
        suggested_severity=suggested,
        confidence=confidence,
        reasoning=reasoning,
        model=settings.ollama_model,
        triaged_at=datetime.now(timezone.utc).isoformat(),
    )


async def _ensure_repo_path(
    scan: ScanRecord,
    git_service: GitService,
) -> tuple[Path | None, Path | None]:
    """Return (repo_path, temp_path_to_cleanup). Re-clones if needed."""
    if scan.clone_path:
        p = Path(scan.clone_path)
        if p.is_dir():
            return p, None

    triage_id = f"{scan.id}-triage"
    try:
        path = await git_service.clone(scan.repo_url, triage_id, branch=scan.branch)
        return path, path
    except Exception:
        return None, None


async def run_scan_triage(
    session: AsyncSession,
    scan_id: str,
    git_service: GitService,
) -> TriageSummary:
    scan = await session.get(ScanRecord, scan_id)
    if not scan:
        raise ValueError("Scan not found")

    result = await session.execute(
        select(FindingRecord).where(
            FindingRecord.scan_id == scan_id,
            FindingRecord.is_false_positive.is_(False),
        )
    )
    findings = list(result.scalars().all())
    pending = [f for f in findings if not f.ai_triage][:MAX_FINDINGS_PER_RUN]

    if not pending:
        summary = TriageSummary(
            scan_id=scan_id,
            triaged=0,
            skipped=0,
            errors=0,
            status="completed",
            message="No findings pending AI review",
        )
        _write_ai_meta(
            scan,
            status="completed",
            triaged=0,
            errors=0,
            total=0,
            message=summary.message,
        )
        await session.commit()
        return summary

    repo_path, cleanup_path = await _ensure_repo_path(scan, git_service)
    repo_map = None
    if repo_path:
        try:
            repo_map = build_repo_map(repo_path, scan)
        except OSError:
            repo_map = None
    triaged = 0
    errors = 0

    try:
        for finding in pending:
            try:
                prompt = build_finding_prompt(
                    finding,
                    scan,
                    repo_path,
                    repo_map=repo_map,
                    all_findings=findings,
                )
                raw = await chat_json(SYSTEM_PROMPT, prompt)
                triage = _apply_safety_rules(finding, raw)
                finding.ai_triage = triage.model_dump(mode="json")
                if finding.original_severity is None:
                    finding.original_severity = finding.severity
                triaged += 1
            except (OllamaError, ValueError, KeyError, TypeError):
                errors += 1

            _write_ai_meta(
                scan,
                status="running",
                triaged=triaged,
                errors=errors,
                total=len(pending),
                message=f"Reviewed {triaged}/{len(pending)} finding(s)…",
            )
            await session.commit()

        skipped = len(findings) - len(pending)
        if triaged == 0 and errors > 0:
            message = (
                f"AI review failed for all {errors} finding(s). "
                "Open Settings to check Ollama status — the model may not be running correctly."
            )
            run_status = "failed"
        else:
            message = f"AI reviewed {triaged} finding(s)" + (f", {errors} error(s)" if errors else "")
            run_status = "completed"

        _write_ai_meta(
            scan,
            status=run_status,
            triaged=triaged,
            errors=errors,
            total=len(pending),
            message=message,
        )
        await session.commit()
    except Exception as exc:
        _write_ai_meta(
            scan,
            status="failed",
            triaged=triaged,
            errors=errors,
            total=len(pending),
            message=f"AI review failed: {exc}",
        )
        await session.commit()
        raise
    finally:
        if cleanup_path and cleanup_path.is_dir():
            shutil.rmtree(cleanup_path, ignore_errors=True)

    return TriageSummary(
        scan_id=scan_id,
        triaged=triaged,
        skipped=skipped,
        errors=errors,
        status=run_status,
        pending=0,
        total=len(pending),
        message=message,
    )


async def apply_ai_verdict(
    session: AsyncSession,
    finding_id: str,
    accepted: bool | None,
) -> bool:
    finding = await session.get(FindingRecord, finding_id)
    if not finding or not finding.ai_triage:
        return False

    was_accepted = finding.ai_verdict_accepted is True
    finding.ai_verdict_accepted = accepted
    triage = AiTriageResult.model_validate(finding.ai_triage)

    if accepted:
        if triage.verdict == AiVerdict.DISMISS:
            finding.is_false_positive = True
        elif triage.suggested_severity.value != finding.severity:
            if finding.original_severity is None:
                finding.original_severity = finding.severity
            finding.severity = triage.suggested_severity.value
    elif was_accepted:
        # Reversing an acceptance must undo what that acceptance applied, otherwise a
        # reviewer who changes their mind is left with a half-applied AI decision.
        # This covers both rejecting (accepted=False) and clearing it (accepted=None).
        if triage.verdict == AiVerdict.DISMISS:
            finding.is_false_positive = False
        if finding.original_severity is not None:
            finding.severity = finding.original_severity

    await session.commit()
    return True
