"""Scanner registry — shared list used by orchestrator and API."""

from backend.app.scanners.base import ScannerAdapter
from backend.app.scanners.dependency import DependencyScanner
from backend.app.scanners.gitleaks import GitleaksScanner
from backend.app.scanners.semgrep import SemgrepScanner

SCANNER_META: dict[str, dict[str, str]] = {
    "gitleaks": {"label": "Gitleaks", "category": "secrets", "description": "Hardcoded credentials"},
    "semgrep": {"label": "Semgrep", "category": "sast", "description": "Static security analysis"},
    "dependency-audit": {
        "label": "Dependency Audit",
        "category": "dependency",
        "description": "pip-audit / npm audit",
    },
}


def get_scanners() -> list[ScannerAdapter]:
    return [GitleaksScanner(), SemgrepScanner(), DependencyScanner()]


async def list_scanner_status() -> list[dict]:
    results = []
    for scanner in get_scanners():
        meta = SCANNER_META.get(scanner.name, {})
        results.append(
            {
                "name": scanner.name,
                "label": meta.get("label", scanner.name),
                "category": meta.get("category", "unknown"),
                "description": meta.get("description", ""),
                "available": await scanner.is_available(),
            }
        )
    return results
