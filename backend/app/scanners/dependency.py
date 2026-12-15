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


class DependencyScanner(ScannerAdapter):
    name = "dependency-audit"

    async def is_available(self) -> bool:
        return shutil.which("pip-audit") is not None or shutil.which("npm") is not None

    async def scan(self, repo_path: Path) -> list[FindingCreate]:
        findings: list[FindingCreate] = []
        if (repo_path / "requirements.txt").exists() or list(repo_path.glob("**/requirements.txt")):
            findings.extend(await self._pip_audit(repo_path))
        if (repo_path / "package.json").exists():
            findings.extend(await self._npm_audit(repo_path))
        return findings

    async def _pip_audit(self, repo_path: Path) -> list[FindingCreate]:
        if not shutil.which("pip-audit"):
            return []

        req_files = list(repo_path.glob("requirements*.txt"))
        if not req_files:
            return []

        cmd = ["pip-audit", "-r", str(req_files[0]), "--format", "json", "--progress-spinner", "off"]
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
        for dep in data.get("dependencies", []):
            for vuln in dep.get("vulns", []):
                severity = self._cvss_to_severity(vuln.get("fix_versions", []))
                findings.append(
                    FindingCreate(
                        category=FindingCategory.DEPENDENCY,
                        severity=severity,
                        confidence=Confidence.CONFIRMED,
                        title=f"Vulnerable dependency: {dep.get('name', 'unknown')} {dep.get('version', '')}",
                        description=vuln.get("description", "Known vulnerability in dependency"),
                        file=str(req_files[0].relative_to(repo_path)),
                        rule_id=f"pip-audit.{vuln.get('id', 'unknown')}",
                        cwe="CWE-1395",
                        remediation=f"Upgrade to {', '.join(vuln.get('fix_versions', [])) or 'a patched version'}",
                        scanner="pip-audit",
                        raw_refs=[vuln.get("id", "")],
                    )
                )
        return findings

    async def _npm_audit(self, repo_path: Path) -> list[FindingCreate]:
        if not shutil.which("npm"):
            return []

        cmd = ["npm", "audit", "--json", "--prefix", str(repo_path)]
        proc = await asyncio.create_subprocess_exec(
            *cmd,
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.PIPE,
        )
        stdout, _ = await proc.communicate()

        try:
            data = json.loads(stdout.decode())
        except json.JSONDecodeError:
            return []

        findings: list[FindingCreate] = []
        advisories = data.get("vulnerabilities", data.get("advisories", {}))

        if isinstance(advisories, dict):
            for name, adv in advisories.items():
                if isinstance(adv, dict) and adv.get("via"):
                    severity_str = adv.get("severity", "moderate").lower()
                    findings.append(
                        FindingCreate(
                            category=FindingCategory.DEPENDENCY,
                            severity=self._npm_severity(severity_str),
                            confidence=Confidence.CONFIRMED,
                            title=f"Vulnerable npm package: {name}",
                            description=str(adv.get("via", "")),
                            file="package.json",
                            rule_id=f"npm-audit.{name}",
                            cwe="CWE-1395",
                            remediation=f"Run npm audit fix or upgrade {name}",
                            scanner="npm-audit",
                            raw_refs=[name],
                        )
                    )
        return findings

    def _cvss_to_severity(self, fix_versions: list) -> Severity:
        return Severity.HIGH if fix_versions else Severity.CRITICAL

    def _npm_severity(self, severity: str) -> Severity:
        mapping = {
            "critical": Severity.CRITICAL,
            "high": Severity.HIGH,
            "moderate": Severity.MEDIUM,
            "low": Severity.LOW,
            "info": Severity.INFO,
        }
        return mapping.get(severity, Severity.MEDIUM)
