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
from backend.app.utils.redaction import redact_snippet
from backend.app.utils.repo_paths import normalize_repo_path


class SemgrepScanner(ScannerAdapter):
    name = "semgrep"

    RULESETS = [
        "p/security-audit",
        "p/secrets",
        "p/owasp-top-ten",
    ]

    async def is_available(self) -> bool:
        return shutil.which("semgrep") is not None

    async def scan(self, repo_path: Path) -> list[FindingCreate]:
        if not await self.is_available():
            return []

        cmd = [
            "semgrep",
            "--json",
            "--quiet",
            "--metrics=off",
        ]
        for ruleset in self.RULESETS:
            cmd.extend(["--config", ruleset])
        cmd.append(str(repo_path))

        proc = await asyncio.create_subprocess_exec(
            *cmd,
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.PIPE,
        )
        stdout, _ = await proc.communicate()

        if proc.returncode not in (0, 1):
            return []

        try:
            data = json.loads(stdout.decode())
        except json.JSONDecodeError:
            return []

        findings: list[FindingCreate] = []
        for result in data.get("results", []):
            extra = result.get("extra", {})
            metadata = extra.get("metadata", {})
            severity_str = metadata.get("severity", extra.get("severity", "WARNING")).upper()
            severity = self._map_severity(severity_str)
            category = self._map_category(metadata.get("category", ""), extra.get("message", ""))

            findings.append(
                FindingCreate(
                    category=category,
                    severity=severity,
                    confidence=Confidence.LIKELY,
                    title=extra.get("message", result.get("check_id", "Semgrep finding")),
                    description=metadata.get("description", extra.get("message", "")),
                    file=normalize_repo_path(result.get("path", ""), repo_path),
                    line_start=result.get("start", {}).get("line"),
                    line_end=result.get("end", {}).get("line"),
                    snippet=redact_snippet(self._snippet(result, repo_path)),
                    rule_id=result.get("check_id", ""),
                    cwe=metadata.get("cwe", [""])[0] if metadata.get("cwe") else "",
                    remediation=metadata.get(
                        "remediation",
                        "Review and fix the identified security issue.",
                    ),
                    scanner=self.name,
                    raw_refs=[result.get("check_id", "")],
                )
            )
        return findings

    def _snippet(self, result: dict, repo_path: Path) -> str:
        """Semgrep withholds matched lines without a login; read them from the clone instead."""
        lines = result.get("extra", {}).get("lines", "")
        if lines and lines.strip() != "requires login":
            return lines

        start = result.get("start", {}).get("line")
        end = result.get("end", {}).get("line") or start
        if not start:
            return ""
        try:
            path = Path(result.get("path", ""))
            if not path.is_absolute():
                path = repo_path / path
            source = path.read_text(errors="replace").splitlines()
        except OSError:
            return ""
        return "\n".join(source[start - 1 : end])

    def _map_severity(self, severity: str) -> Severity:
        mapping = {
            "CRITICAL": Severity.CRITICAL,
            "ERROR": Severity.HIGH,
            "HIGH": Severity.HIGH,
            "WARNING": Severity.MEDIUM,
            "MEDIUM": Severity.MEDIUM,
            "LOW": Severity.LOW,
            "INFO": Severity.INFO,
        }
        return mapping.get(severity, Severity.MEDIUM)

    def _map_category(self, category: str, message: str) -> FindingCategory:
        cat_lower = (category + " " + message).lower()
        if "secret" in cat_lower or "credential" in cat_lower or "password" in cat_lower:
            return FindingCategory.SECRET
        if "dependency" in cat_lower or "cve" in cat_lower:
            return FindingCategory.DEPENDENCY
        if "misconfig" in cat_lower or "terraform" in cat_lower or "docker" in cat_lower:
            return FindingCategory.MISCONFIGURATION
        return FindingCategory.VULNERABILITY
