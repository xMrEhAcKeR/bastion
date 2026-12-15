from pathlib import Path

import pytest

from backend.app.db.models import FindingRecord, ScanRecord
from backend.app.services.context_builder import (
    build_code_context,
    build_finding_location_context,
    build_finding_prompt,
    build_repo_map,
    classify_path_role,
)

FIXTURE_REPO = Path(__file__).parent / "fixtures" / "vulnerable-repo"


@pytest.fixture
def scan_record() -> ScanRecord:
    return ScanRecord(
        id="scan-1",
        repo_url="https://gitlab.example.com/group/vulnerable-repo",
        branch="main",
        status="completed",
        scan_meta={"files_indexed": 12},
    )


@pytest.fixture
def sample_finding() -> FindingRecord:
    return FindingRecord(
        id="f1",
        scan_id="scan-1",
        category="vulnerability",
        severity="high",
        confidence="likely",
        title="Command injection",
        description="User input passed to shell",
        file="src/vulnerable.py",
        line_start=6,
        snippet='subprocess.call(user_input, shell=True)',
        scanner="semgrep",
        rule_id="python.lang.security.audit.subprocess-shell-true",
    )


def test_classify_path_roles():
    assert classify_path_role("tests/unit/test_auth.py") == "test_or_fixture"
    assert classify_path_role("infra/main.tf") == "infrastructure"
    assert classify_path_role("config/secrets.py") == "configuration"
    assert classify_path_role("src/vulnerable.py") == "source"


def test_build_repo_map_includes_tree_and_stack(scan_record: ScanRecord):
    repo_map = build_repo_map(FIXTURE_REPO, scan_record)
    assert repo_map is not None
    assert repo_map.total_source_files >= 3
    assert "package.json" in repo_map.stack_markers
    assert "src/" in repo_map.directory_tree
    assert ".py" in repo_map.languages
    assert repo_map.files_indexed == 12


def test_build_finding_location_context_lists_same_directory(
    sample_finding: FindingRecord,
):
    location = build_finding_location_context(sample_finding, FIXTURE_REPO, [sample_finding])
    assert location.path_role == "source"
    assert "vulnerable.py" in location.same_directory


def test_build_finding_location_context_includes_sibling_findings(
    sample_finding: FindingRecord,
):
    sibling = FindingRecord(
        id="f2",
        scan_id="scan-1",
        category="vulnerability",
        severity="medium",
        confidence="likely",
        title="SQL injection",
        file="src/vulnerable.py",
        line_start=10,
        scanner="semgrep",
    )
    location = build_finding_location_context(
        sample_finding, FIXTURE_REPO, [sample_finding, sibling]
    )
    assert len(location.sibling_findings) == 1
    assert "SQL injection" in location.sibling_findings[0]


def test_build_code_context_includes_full_file_for_small_files(
    sample_finding: FindingRecord,
):
    code = build_code_context(sample_finding, FIXTURE_REPO)
    assert code.file_view_mode == "full"
    assert "subprocess.call" in code.file_view
    assert "run_user_command" in code.file_view


def test_build_finding_prompt_structured_sections(
    scan_record: ScanRecord,
    sample_finding: FindingRecord,
):
    prompt = build_finding_prompt(
        sample_finding,
        scan_record,
        FIXTURE_REPO,
        all_findings=[sample_finding],
    )
    assert "## Repository map" in prompt
    assert "### Directory tree" in prompt
    assert "## Finding location in repo" in prompt
    assert "## Code context (redacted)" in prompt
    assert "### Full file" in prompt
    assert "src/vulnerable.py" in prompt
    assert "Command injection" in prompt
    assert '"verdict"' in prompt


def test_build_finding_prompt_without_repo_clone(
    scan_record: ScanRecord,
    sample_finding: FindingRecord,
):
    prompt = build_finding_prompt(sample_finding, scan_record, None)
    assert "Repository clone unavailable" in prompt
    assert "Command injection" in prompt
