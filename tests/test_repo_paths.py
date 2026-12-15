import pytest
from pathlib import Path

from backend.app.utils.repo_paths import normalize_repo_path


@pytest.fixture
def repo(tmp_path: Path) -> Path:
    repo = tmp_path / "myproject"
    (repo / "src").mkdir(parents=True)
    (repo / "src" / "app.py").write_text("x = 1\n")
    return repo


def test_relative_path_unchanged(repo: Path):
    assert normalize_repo_path("src/app.py", repo) == "src/app.py"


def test_absolute_path_to_relative(repo: Path):
    assert normalize_repo_path(str(repo / "src" / "app.py"), repo) == "src/app.py"


def test_strips_leading_dot_slash(repo: Path):
    assert normalize_repo_path("./src/app.py", repo) == "src/app.py"


def test_windows_separators(repo: Path):
    assert normalize_repo_path("src\\app.py", repo) == "src/app.py"


def test_clone_absolute_path(repo: Path):
    clone_root = repo.parent / "clones" / "scan-id"
    file_path = clone_root / "utils" / "config.py"
    file_path.parent.mkdir(parents=True)
    file_path.write_text("key=1")
    assert normalize_repo_path(str(file_path), clone_root) == "utils/config.py"
