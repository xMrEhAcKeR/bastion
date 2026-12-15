from __future__ import annotations

import re
from pathlib import Path

from backend.app.db.models import FindingRecord, ScanRecord
from backend.app.models.ai_context import CodeContext, FindingLocationContext, RepoMap
from backend.app.utils.redaction import redact_snippet

# Bounded context limits — tuned for ~7B local models (~8k–12k prompt chars).
SURROUNDING_LINES = 20
FULL_FILE_MAX_LINES = 250
TREE_MAX_DEPTH = 3
TREE_MAX_ENTRIES = 100
README_MAX_LINES = 40
RELATED_FILES_MAX = 2
RELATED_FILE_MAX_LINES = 80
PROMPT_MAX_CHARS = 14_000
SKIP_DIR_NAMES = {
    ".git",
    ".hg",
    ".svn",
    "node_modules",
    ".venv",
    "venv",
    "vendor",
    "dist",
    "build",
    "__pycache__",
    ".tox",
    ".mypy_cache",
    ".pytest_cache",
    "target",
}
STACK_MARKERS = (
    "package.json",
    "package-lock.json",
    "pnpm-lock.yaml",
    "yarn.lock",
    "pyproject.toml",
    "requirements.txt",
    "Pipfile",
    "go.mod",
    "Cargo.toml",
    "Gemfile",
    "composer.json",
    "pom.xml",
    "build.gradle",
    "Dockerfile",
    "docker-compose.yml",
    "docker-compose.yaml",
    ".gitlab-ci.yml",
    "Makefile",
)
CONFIG_FILES = (
    ".gitlab-ci.yml",
    "Dockerfile",
    "docker-compose.yml",
    "docker-compose.yaml",
    ".env.example",
    "terraform.tf",
    "main.tf",
    "values.yaml",
    "Chart.yaml",
)
README_NAMES = ("README.md", "README.rst", "README.txt", "README")
PATH_ROLE_HINTS = {
    "test_or_fixture": (
        "test",
        "tests",
        "__tests__",
        "spec",
        "specs",
        "fixture",
        "fixtures",
        "mock",
        "mocks",
        "example",
        "examples",
        "sample",
        "samples",
        "demo",
        "e2e",
    ),
    "documentation": ("docs", "doc", "wiki"),
    "infrastructure": ("infra", "terraform", "helm", "k8s", "kubernetes", "deploy"),
    "configuration": ("config", "configs", "settings", ".github", ".gitlab"),
}
SOURCE_EXTENSIONS = {
    ".py",
    ".js",
    ".ts",
    ".tsx",
    ".jsx",
    ".go",
    ".rs",
    ".java",
    ".rb",
    ".php",
    ".cs",
    ".swift",
    ".kt",
    ".scala",
    ".sh",
    ".yaml",
    ".yml",
    ".json",
    ".tf",
    ".hcl",
}
IMPORT_PATTERN = re.compile(r"^\s*(?:from\s+([\w.]+)\s+import|import\s+([\w.]+))")


def _iter_repo_files(repo_path: Path) -> list[Path]:
    files: list[Path] = []
    for path in repo_path.rglob("*"):
        if not path.is_file():
            continue
        if any(part in SKIP_DIR_NAMES for part in path.relative_to(repo_path).parts):
            continue
        files.append(path)
    return files


def _build_directory_tree(repo_path: Path) -> str:
    lines: list[str] = []
    count = 0

    def walk(current: Path, prefix: str, depth: int) -> None:
        nonlocal count
        if depth > TREE_MAX_DEPTH or count >= TREE_MAX_ENTRIES:
            return
        try:
            entries = sorted(
                current.iterdir(),
                key=lambda p: (not p.is_dir(), p.name.lower()),
            )
        except OSError:
            return
        for entry in entries:
            if entry.name in SKIP_DIR_NAMES or entry.name.startswith("."):
                continue
            count += 1
            if count > TREE_MAX_ENTRIES:
                lines.append(f"{prefix}… (tree truncated at {TREE_MAX_ENTRIES} entries)")
                return
            if entry.is_dir():
                lines.append(f"{prefix}{entry.name}/")
                walk(entry, prefix + "  ", depth + 1)
            else:
                lines.append(f"{prefix}{entry.name}")

    walk(repo_path, "", 0)
    return "\n".join(lines) if lines else "(empty repository)"


def _detect_languages(repo_path: Path) -> dict[str, int]:
    counts: dict[str, int] = {}
    for path in _iter_repo_files(repo_path):
        ext = path.suffix.lower() or "(no ext)"
        counts[ext] = counts.get(ext, 0) + 1
    return dict(sorted(counts.items(), key=lambda item: (-item[1], item[0]))[:12])


def _read_readme_excerpt(repo_path: Path) -> str:
    for name in README_NAMES:
        readme = repo_path / name
        if readme.is_file():
            try:
                lines = readme.read_text(encoding="utf-8", errors="replace").splitlines()
            except OSError:
                return ""
            excerpt = "\n".join(redact_snippet(line) for line in lines[:README_MAX_LINES])
            if len(lines) > README_MAX_LINES:
                excerpt += f"\n… ({len(lines) - README_MAX_LINES} more lines)"
            return excerpt
    return ""


def classify_path_role(file_rel: str) -> str:
    normalized = file_rel.replace("\\", "/").lower()
    parts = normalized.split("/")
    basename = parts[-1] if parts else normalized

    for role, hints in PATH_ROLE_HINTS.items():
        if any(hint in parts for hint in hints):
            return role
    if basename.startswith("test_") or basename.endswith("_test.py"):
        return "test_or_fixture"
    if normalized.endswith((".md", ".rst", ".txt")) and "readme" not in basename:
        return "documentation"
    if normalized.endswith((".yaml", ".yml", ".json", ".toml", ".ini", ".env")):
        return "configuration"
    return "source"


def build_repo_map(repo_path: Path | None, scan: ScanRecord) -> RepoMap | None:
    if not repo_path or not repo_path.is_dir():
        return None

    files = _iter_repo_files(repo_path)
    source_files = [f for f in files if f.suffix.lower() in SOURCE_EXTENSIONS]
    stack_markers = [name for name in STACK_MARKERS if (repo_path / name).exists()]
    config_files = [
        str(path.relative_to(repo_path))
        for name in CONFIG_FILES
        if (path := repo_path / name).exists()
    ]
    scan_meta = scan.scan_meta or {}

    return RepoMap(
        url=scan.repo_url,
        branch=scan.branch,
        files_indexed=scan_meta.get("files_indexed"),
        directory_tree=_build_directory_tree(repo_path),
        languages=_detect_languages(repo_path),
        stack_markers=stack_markers,
        config_files=config_files,
        readme_excerpt=_read_readme_excerpt(repo_path),
        total_source_files=len(source_files),
    )


def _format_numbered_lines(lines: list[str], start_line: int = 1) -> str:
    return "\n".join(
        f"{start_line + idx}: {redact_snippet(line_text)}"
        for idx, line_text in enumerate(lines)
    )


def read_file_view(repo_path: Path, file_rel: str, line: int | None) -> tuple[str, str]:
    if not file_rel:
        return "", "window"
    file_path = repo_path / file_rel
    if not file_path.is_file():
        return "", "window"
    try:
        lines = file_path.read_text(encoding="utf-8", errors="replace").splitlines()
    except OSError:
        return "", "window"

    if len(lines) <= FULL_FILE_MAX_LINES:
        return _format_numbered_lines(lines), "full"

    if line is None:
        window = lines[: min(len(lines), SURROUNDING_LINES * 2 + 1)]
        return _format_numbered_lines(window), "window"

    idx = max(0, line - 1)
    start = max(0, idx - SURROUNDING_LINES)
    end = min(len(lines), idx + SURROUNDING_LINES + 1)
    return _format_numbered_lines(lines[start:end], start_line=start + 1), "window"


def _list_same_directory(repo_path: Path, file_rel: str) -> list[str]:
    if not file_rel:
        return []
    directory = (repo_path / file_rel).parent
    if not directory.is_dir():
        return []
    try:
        return sorted(
            entry.name
            for entry in directory.iterdir()
            if entry.is_file() and not entry.name.startswith(".")
        )[:20]
    except OSError:
        return []


def _resolve_local_import(module: str, repo_path: Path, source_file: Path) -> Path | None:
    parts = module.split(".")
    candidates = [
        repo_path.joinpath(*parts).with_suffix(".py"),
        repo_path.joinpath(*parts, "__init__.py"),
        source_file.parent.joinpath(*parts).with_suffix(".py"),
        source_file.parent.joinpath(*parts, "__init__.py"),
    ]
    for candidate in candidates:
        if candidate.is_file():
            try:
                candidate.relative_to(repo_path)
            except ValueError:
                continue
            return candidate
    return None


def _related_file_excerpts(repo_path: Path, file_rel: str) -> dict[str, str]:
    if not file_rel:
        return {}
    source_file = repo_path / file_rel
    if not source_file.is_file() or source_file.suffix.lower() != ".py":
        return {}

    try:
        lines = source_file.read_text(encoding="utf-8", errors="replace").splitlines()
    except OSError:
        return {}

    related: dict[str, str] = {}
    for line in lines[:80]:
        match = IMPORT_PATTERN.match(line)
        if not match:
            continue
        module = match.group(1) or match.group(2) or ""
        if not module or module.startswith(("os", "sys", "json", "re", "typing")):
            continue
        resolved = _resolve_local_import(module.split(".")[0], repo_path, source_file)
        if not resolved:
            continue
        rel = str(resolved.relative_to(repo_path))
        if rel in related:
            continue
        try:
            content_lines = resolved.read_text(encoding="utf-8", errors="replace").splitlines()
        except OSError:
            continue
        excerpt = _format_numbered_lines(content_lines[:RELATED_FILE_MAX_LINES])
        related[rel] = excerpt
        if len(related) >= RELATED_FILES_MAX:
            break
    return related


def build_finding_location_context(
    finding: FindingRecord,
    repo_path: Path | None,
    all_findings: list[FindingRecord],
) -> FindingLocationContext:
    file_rel = finding.file or ""
    same_directory = _list_same_directory(repo_path, file_rel) if repo_path else []
    siblings = [
        f"- {other.title} ({other.severity}, {other.scanner or 'scanner'}) "
        f"at line {other.line_start or '?'}"
        for other in all_findings
        if other.id != finding.id and other.file == file_rel
    ][:8]

    return FindingLocationContext(
        path_role=classify_path_role(file_rel),
        file=file_rel,
        line=finding.line_start,
        same_directory=same_directory,
        sibling_findings=siblings,
    )


def build_code_context(
    finding: FindingRecord,
    repo_path: Path | None,
) -> CodeContext:
    snippet = redact_snippet(finding.snippet or "")
    file_view = ""
    file_view_mode = "window"
    related_files: dict[str, str] = {}

    if repo_path:
        file_view, file_view_mode = read_file_view(
            repo_path, finding.file, finding.line_start
        )
        related_files = _related_file_excerpts(repo_path, finding.file)

    return CodeContext(
        snippet=snippet,
        file_view=file_view,
        file_view_mode=file_view_mode,
        related_files=related_files,
    )


def _format_repo_map_section(repo_map: RepoMap | None) -> str:
    if not repo_map:
        return "## Repository map\nRepository clone unavailable — triage using finding metadata only."

    languages = ", ".join(f"{ext} ({count})" for ext, count in repo_map.languages.items()) or "unknown"
    stack = ", ".join(repo_map.stack_markers) if repo_map.stack_markers else "none detected"
    configs = ", ".join(repo_map.config_files) if repo_map.config_files else "none detected"
    indexed = (
        str(repo_map.files_indexed)
        if repo_map.files_indexed is not None
        else str(repo_map.total_source_files)
    )

    sections = [
        "## Repository map",
        f"- URL: {repo_map.url}",
        f"- Branch: {repo_map.branch or 'default'}",
        f"- Files indexed: {indexed}",
        f"- Source files in clone: {repo_map.total_source_files}",
        f"- Languages/extensions: {languages}",
        f"- Stack markers: {stack}",
        f"- Config/infra files: {configs}",
        "",
        "### Directory tree",
        repo_map.directory_tree,
    ]
    if repo_map.readme_excerpt:
        sections.extend(["", "### README excerpt (redacted)", repo_map.readme_excerpt])
    return "\n".join(sections)


def _format_location_section(location: FindingLocationContext) -> str:
    same_dir = ", ".join(location.same_directory) if location.same_directory else "n/a"
    siblings = (
        "\n".join(location.sibling_findings)
        if location.sibling_findings
        else "No other findings in this file."
    )
    return "\n".join(
        [
            "## Finding location in repo",
            f"- Path role: {location.path_role}",
            f"- File: {location.file}:{location.line or '?'}",
            f"- Same directory files: {same_dir}",
            "",
            "### Other findings in this file",
            siblings,
        ]
    )


def _format_code_section(code: CodeContext) -> str:
    sections = [
        "## Code context (redacted)",
        "",
        "### Scanner snippet",
        code.snippet or "N/A",
        "",
        f"### {'Full file' if code.file_view_mode == 'full' else 'Surrounding lines'}",
        code.file_view or "N/A",
    ]
    if code.related_files:
        sections.append("")
        sections.append("### Related local files")
        for path, excerpt in code.related_files.items():
            sections.extend([f"#### {path}", excerpt])
    return "\n".join(sections)


def build_finding_prompt(
    finding: FindingRecord,
    scan: ScanRecord,
    repo_path: Path | None,
    repo_map: RepoMap | None = None,
    all_findings: list[FindingRecord] | None = None,
) -> str:
    if repo_map is None and repo_path:
        repo_map = build_repo_map(repo_path, scan)

    peers = all_findings or [finding]
    location = build_finding_location_context(finding, repo_path, peers)
    code = build_code_context(finding, repo_path)

    prompt = f"""Review this security scanner finding using the full repository context below.
Map the finding to the repo layout, path role, neighboring files, and related code before deciding.

{_format_repo_map_section(repo_map)}

## Scanner finding
- Title: {finding.title}
- Category: {finding.category}
- Scanner severity: {finding.severity}
- Confidence: {finding.confidence}
- Scanner: {finding.scanner}
- Rule: {finding.rule_id}
- CWE: {finding.cwe or 'N/A'}
- Description: {(finding.description or 'N/A')[:500]}
- Remediation hint: {(finding.remediation or 'N/A')[:300]}

{_format_location_section(location)}

{_format_code_section(code)}

## Response format
Respond with JSON only:
{{
  "verdict": "keep|dismiss|needs_review",
  "suggested_severity": "critical|high|medium|low|info",
  "confidence": 0.0 to 1.0,
  "reasoning": "one short sentence referencing repo/path context; do not repeat secrets"
}}

## Triage rules
- Use the directory tree and path role to distinguish production code vs tests/fixtures/examples.
- Use sibling findings and related files to detect duplicate or cascading issues.
- dismiss only for clear false positives (test fixtures, examples, placeholders, docs).
- never dismiss confirmed secrets in production paths without strong evidence.
- adjust severity based on reachability and file role (auth/secrets/infra higher; tests lower).
"""

    if len(prompt) > PROMPT_MAX_CHARS:
        prompt = prompt[:PROMPT_MAX_CHARS] + "\n\n… (context truncated to model limits)"
    return prompt
