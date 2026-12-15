import asyncio
import json
import shutil
from pathlib import Path

from backend.app.models.finding import (
    Confidence,
    FindingCreate,
    FindingCategory,
    Severity,
)
from backend.app.scanners.base import ScannerAdapter
from backend.app.utils.redaction import redact_secret, redact_snippet
from backend.app.utils.repo_paths import normalize_repo_path


SEVERITY_MAP = {
    "CRITICAL": Severity.CRITICAL,
    "HIGH": Severity.HIGH,
    "MEDIUM": Severity.MEDIUM,
    "LOW": Severity.LOW,
    "INFO": Severity.INFO,
}


class GitleaksScanner(ScannerAdapter):
    name = "gitleaks"

    async def is_available(self) -> bool:
        return shutil.which("gitleaks") is not None

    async def scan(self, repo_path: Path) -> list[FindingCreate]:
        if not await self.is_available():
            return []

        cmd = [
            "gitleaks",
            "detect",
            "--source",
            str(repo_path),
            "--no-git",
            "--report-format",
            "json",
            "--report-path",
            "-",
        ]
        proc = await asyncio.create_subprocess_exec(
            *cmd,
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.PIPE,
        )
        stdout, _ = await proc.communicate()

        if proc.returncode not in (0, 1):
            return []

        try:
            raw = stdout.decode().strip()
            if not raw:
                return []
            items = json.loads(raw)
        except json.JSONDecodeError:
            return []

        findings: list[FindingCreate] = []
        for item in items:
            secret = item.get("Secret", "")
            snippet = item.get("Match", secret)
            # Gitleaks reports the exact secret; mask it directly rather than relying on
            # pattern guesses, which miss provider tokens and unusual variable names.
            if secret:
                snippet = snippet.replace(secret, redact_secret(secret))
            findings.append(
                FindingCreate(
                    category=FindingCategory.SECRET,
                    severity=Severity.CRITICAL,
                    confidence=Confidence.CONFIRMED,
                    title=f"Secret detected: {item.get('RuleID', item.get('Description', 'unknown'))}",
                    description=item.get("Description", "Hardcoded secret detected by Gitleaks"),
                    file=normalize_repo_path(item.get("File", ""), repo_path),
                    line_start=item.get("StartLine"),
                    line_end=item.get("EndLine"),
                    snippet=redact_snippet(snippet),
                    rule_id=f"gitleaks.{item.get('RuleID', 'unknown')}",
                    cwe="CWE-798",
                    remediation="Rotate the exposed credential and move it to a secret manager or environment variable.",
                    scanner=self.name,
                    raw_refs=[item.get("RuleID", "")],
                )
            )
        return findings
