import pytest
import pytest_asyncio
from pathlib import Path

from backend.app.services.normalizer import normalize_findings
from backend.app.models.finding import (
    FindingCreate,
    FindingCategory,
    Severity,
    Confidence,
)
from backend.app.utils.redaction import redact_secret, redact_snippet
from backend.app.services.git_service import GitService
from backend.app.scanners.gitleaks import GitleaksScanner
from backend.app.services.export_service import export_json, export_sarif
from backend.app.models.finding import ScanDetail, ScanStatus, Finding


FIXTURE_REPO = Path(__file__).parent / "fixtures" / "vulnerable-repo"
GITLAB_REPO = "https://gitlab.example.com/group/sub/repo"


def test_redact_secret():
    assert redact_secret("AKIAIOSFODNN7EXAMPLE") == "AKIA************MPLE"
    assert redact_secret("ab") == "**"


def test_redact_snippet_masks_api_key():
    snippet = 'API_KEY = "sk-live-abcdef1234567890"'
    result = redact_snippet(snippet)
    assert "sk-live-abcdef1234567890" not in result


def test_normalize_dedupes():
    f1 = FindingCreate(
        category=FindingCategory.SECRET,
        severity=Severity.CRITICAL,
        confidence=Confidence.LIKELY,
        title="Secret",
        file="config.py",
        line_start=1,
        rule_id="test.rule",
        scanner="semgrep",
    )
    f2 = FindingCreate(
        category=FindingCategory.SECRET,
        severity=Severity.CRITICAL,
        confidence=Confidence.CONFIRMED,
        title="Secret",
        file="config.py",
        line_start=1,
        rule_id="test.rule",
        scanner="gitleaks",
    )
    result = normalize_findings([f1, f2])
    assert len(result) == 1
    assert result[0].confidence == Confidence.CONFIRMED


def test_git_index_files():
    svc = GitService()
    categories = svc.index_files(FIXTURE_REPO)
    total = sum(len(v) for v in categories.values())
    assert total >= 4
    assert len(categories["source"]) >= 1


def test_normalize_gitlab_browser_url():
    svc = GitService()
    url = "https://gitlab.example.com/mygroup/myproject/-/tree/main"
    assert svc.normalize_repo_url(url) == "https://gitlab.example.com/mygroup/myproject"


def test_normalize_gitlab_nested_group():
    svc = GitService()
    url = "https://gitlab.example.com/group/subgroup/project.git"
    assert svc.normalize_repo_url(url) == "https://gitlab.example.com/group/subgroup/project"


def test_rejects_other_hosts():
    svc = GitService()
    with pytest.raises(ValueError, match="gitlab.example.com"):
        svc.normalize_repo_url("https://gitlab.com/foo/bar")
    with pytest.raises(ValueError, match="gitlab.example.com"):
        svc.normalize_repo_url("https://github.com/owner/repo")


def test_detect_gitlab_provider():
    svc = GitService()
    assert svc.detect_provider(GITLAB_REPO) == "gitlab"
    assert svc.detect_provider("https://gitlab.com/foo/bar") is None


def test_gitlab_token_injection():
    svc = GitService()

    class FakeTokenService:
        def get_token(self, _provider="gitlab"):
            return "glpat-test-token"

    svc.token_service = FakeTokenService()
    result = svc._inject_token("https://gitlab.example.com/group/repo")
    assert "oauth2:glpat-test-token@gitlab.example.com" in result
    assert "x-access-token" not in result


@pytest.mark.asyncio
async def test_gitleaks_fixture_repo():
    scanner = GitleaksScanner()
    if not await scanner.is_available():
        pytest.skip("gitleaks not installed")
    findings = await scanner.scan(FIXTURE_REPO)
    assert len(findings) >= 2
    titles = " ".join(f.title.lower() for f in findings)
    assert "aws" in titles or "secret" in titles or "token" in titles


def test_export_json_structure():
    scan = ScanDetail(
        id="test-id",
        repo_url=GITLAB_REPO,
        branch=None,
        status=ScanStatus.COMPLETED,
        created_at="2026-01-01T00:00:00Z",
        completed_at="2026-01-01T00:01:00Z",
        finding_counts={"critical": 1},
        findings=[
            Finding(
                id="f1",
                scan_id="test-id",
                category="secret",
                severity="critical",
                confidence="confirmed",
                title="Test finding",
                description="desc",
                file="test.py",
                line_start=1,
                line_end=1,
                snippet="****",
                rule_id="test",
                cwe="CWE-798",
                remediation="fix it",
                scanner="gitleaks",
            )
        ],
    )
    data = export_json(scan)
    assert data["scan"]["id"] == "test-id"
    assert len(data["findings"]) == 1


def test_export_sarif_structure():
    scan = ScanDetail(
        id="test-id",
        repo_url=GITLAB_REPO,
        branch=None,
        status=ScanStatus.COMPLETED,
        created_at="2026-01-01T00:00:00Z",
        completed_at="2026-01-01T00:01:00Z",
        findings=[],
    )
    sarif = export_sarif(scan)
    assert sarif["version"] == "2.1.0"
    assert "runs" in sarif


def test_semgrep_snippet_falls_back_to_source_when_withheld(tmp_path):
    from backend.app.scanners.semgrep import SemgrepScanner

    (tmp_path / "app.py").write_text("a = 1\nquery = f'SELECT {x}'\nb = 2\n")
    result = {
        "path": str(tmp_path / "app.py"),
        "start": {"line": 2},
        "end": {"line": 2},
        "extra": {"lines": "requires login"},
    }
    assert SemgrepScanner()._snippet(result, tmp_path) == "query = f'SELECT {x}'"
    result["extra"]["lines"] = "real lines"
    assert SemgrepScanner()._snippet(result, tmp_path) == "real lines"


def test_redact_snippet_masks_credentials_by_name_and_shape():
    # Assembled at runtime so no token-shaped literal sits in the repository.
    aws = "h8Kq2VnT0pLx" + "R7cYw9ZdJ4mBs6FgA1uE3oNiXtQy"
    stripe = "sk_" + "live_" + "51NqR8dKz7Yw2LxV4pT9mBc6HgA3uE0oNiXtQyJs5Df8Kr1Zv"
    hook = "https://hooks.slack" + ".com/services/" + "T04K2N8QZ/B05M7R3XW/q8Zt2Lp9Vx4Kc7Rn1Wd6Ys3B"
    db_password = "Xk9v2mQ7" + "pLw4Rt8z"
    cases = {
        f'AWS_SECRET_ACCESS_KEY = "{aws}"': aws[4:-4],
        f'STRIPE_SECRET_KEY = "{stripe}"': stripe[4:-4],
        f'HOOK = "{hook}"': hook[4:-4],
        f'DATABASE_URL = "postgresql://payments:{db_password}@db.internal:5432/payments"': db_password,
    }
    for snippet, secret in cases.items():
        assert secret not in redact_snippet(snippet)


def test_redact_snippet_leaves_code_assigned_to_credential_names():
    line = "token = jwt.sign({ user: req.body.user }, JWT_SECRET)"
    assert redact_snippet(line) == line
