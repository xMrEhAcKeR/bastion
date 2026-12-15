from dataclasses import dataclass, field


@dataclass
class RepoMap:
    """Repository-wide context built once per triage run."""

    url: str
    branch: str | None
    files_indexed: int | None
    directory_tree: str
    languages: dict[str, int]
    stack_markers: list[str]
    config_files: list[str]
    readme_excerpt: str
    total_source_files: int


@dataclass
class FindingLocationContext:
    """How a finding sits within the repository layout."""

    path_role: str
    file: str
    line: int | None
    same_directory: list[str]
    sibling_findings: list[str] = field(default_factory=list)


@dataclass
class CodeContext:
    """Redacted code excerpts sent with a finding."""

    snippet: str
    file_view: str
    file_view_mode: str  # "full" | "window"
    related_files: dict[str, str] = field(default_factory=dict)
