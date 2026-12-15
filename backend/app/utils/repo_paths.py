from pathlib import Path

from backend.app.models.finding import FindingCreate


def normalize_repo_path(file_path: str, repo_path: Path) -> str:
    """Return a repository-relative POSIX path for display and export."""
    if not file_path:
        return ""

    normalized = file_path.replace("\\", "/").strip()
    repo_root = repo_path.resolve()

    try:
        path = Path(file_path)
        if path.is_absolute():
            relative = path.resolve().relative_to(repo_root)
            return relative.as_posix()
    except (ValueError, OSError):
        pass

    repo_str = str(repo_root).replace("\\", "/")
    if normalized.startswith(repo_str + "/"):
        return normalized[len(repo_str) + 1 :]
    if normalized == repo_str:
        return ""

    # Strip common clone-prefix segments if scanners embed partial absolute paths
    for prefix in (repo_str, str(repo_path).replace("\\", "/")):
        if prefix and normalized.startswith(prefix + "/"):
            return normalized[len(prefix) + 1 :]

    return normalized.lstrip("./")


def normalize_finding_paths(findings: list[FindingCreate], repo_path: Path) -> None:
    """Normalize file paths on finding objects in place."""
    for finding in findings:
        finding.file = normalize_repo_path(finding.file, repo_path)
