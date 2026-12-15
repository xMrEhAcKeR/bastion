import asyncio
import re
import shutil
import subprocess
from pathlib import Path
from urllib.parse import urlparse, urlunparse

from backend.app.config import settings
from backend.app.services.token_service import TokenService


class GitService:
    def __init__(self, token_service: TokenService | None = None) -> None:
        self.token_service = token_service or TokenService()
        self.gitlab_host = settings.gitlab_host.lower()

    def normalize_repo_url(self, repo_url: str) -> str:
        """Convert browser/UI URLs into clone-friendly HTTPS URLs."""
        url = repo_url.strip()
        if not url:
            raise ValueError("Repository URL is required")

        if url.startswith("git@"):
            if not self._is_allowed_ssh(url):
                raise ValueError(f"Only {settings.gitlab_host} repositories are supported")
            return url

        if not url.startswith(("http://", "https://")):
            url = f"https://{url}"

        parsed = urlparse(url)
        if parsed.hostname and parsed.hostname.lower() != self.gitlab_host:
            raise ValueError(f"Only https://{settings.gitlab_host}/… repositories are supported")

        path = parsed.path.rstrip("/")
        if "/-/" in path:
            path = path.split("/-/")[0]
        if path.endswith(".git"):
            path = path[:-4]
        if not path or path == "/":
            raise ValueError("Invalid repository URL — could not extract repo path")

        return urlunparse((parsed.scheme, parsed.netloc, path, "", "", ""))

    def _is_allowed_ssh(self, url: str) -> bool:
        return url.lower().startswith(f"git@{self.gitlab_host}:")

    def detect_provider(self, repo_url: str) -> str | None:
        try:
            self.normalize_repo_url(repo_url)
            return "gitlab"
        except ValueError:
            return None

    def _inject_token(self, repo_url: str, provider: str | None = None) -> str:
        if repo_url.startswith("git@"):
            return repo_url

        token = self.token_service.get_token()
        if not token:
            return repo_url

        parsed = urlparse(repo_url)
        if parsed.scheme not in ("http", "https"):
            return repo_url

        return urlunparse(
            (parsed.scheme, f"oauth2:{token}@{parsed.netloc}", parsed.path, "", "", "")
        )

    async def clone(
        self,
        repo_url: str,
        scan_id: str,
        branch: str | None = None,
        provider: str | None = None,
    ) -> Path:
        normalized = self.normalize_repo_url(repo_url)

        dest = settings.clone_dir / scan_id
        if dest.exists():
            shutil.rmtree(dest, ignore_errors=True)
        dest.mkdir(parents=True, exist_ok=True)

        auth_url = self._inject_token(normalized)
        cmd = [
            "git",
            "clone",
            "--depth",
            str(settings.max_clone_depth),
            "--single-branch",
        ]
        if branch:
            cmd.extend(["--branch", branch])
        cmd.extend([auth_url, str(dest)])

        proc = await asyncio.create_subprocess_exec(
            *cmd,
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.PIPE,
        )
        _, stderr = await proc.communicate()
        if proc.returncode != 0:
            err = stderr.decode().strip()
            err = re.sub(r"oauth2:[^\s@]+", "oauth2:***", err)
            err = re.sub(r"https://[^:]+:[^@]+@", "https://***:***@", err)
            if "authentication failed" in err.lower() or "could not read" in err.lower():
                hint = (
                    f" Add SCA_GITLAB_TOKEN to .env (read_repository scope on "
                    f"{settings.gitlab_host})."
                )
                raise RuntimeError(f"Git clone failed: authentication required.{hint} Details: {err}")
            raise RuntimeError(f"Git clone failed: {err}")

        return dest

    async def cleanup(self, scan_id: str) -> None:
        dest = settings.clone_dir / scan_id
        if dest.exists():
            await asyncio.to_thread(shutil.rmtree, dest, ignore_errors=True)

    def index_files(self, repo_path: Path) -> dict[str, list[Path]]:
        skip_dirs = {
            ".git",
            "node_modules",
            "vendor",
            "dist",
            "build",
            ".venv",
            "venv",
            "__pycache__",
        }
        skip_ext = {".min.js", ".map", ".lock"}

        categories: dict[str, list[Path]] = {
            "source": [],
            "config": [],
            "lockfiles": [],
            "iac": [],
            "other": [],
        }

        lock_names = {
            "package-lock.json",
            "yarn.lock",
            "pnpm-lock.yaml",
            "Pipfile.lock",
            "poetry.lock",
            "Cargo.lock",
            "go.sum",
        }
        config_names = {
            ".env",
            ".env.example",
            "docker-compose.yml",
            "docker-compose.yaml",
            "Dockerfile",
        }
        iac_ext = {".tf", ".tfvars", ".yaml", ".yml"}

        for path in repo_path.rglob("*"):
            if not path.is_file():
                continue
            parts = set(path.parts)
            if parts & skip_dirs:
                continue
            if any(str(path).endswith(ext) for ext in skip_ext):
                continue

            rel = path.relative_to(repo_path)
            name = path.name

            if name in lock_names:
                categories["lockfiles"].append(rel)
            elif name in config_names or name.endswith((".toml", ".ini", ".cfg", ".conf")):
                categories["config"].append(rel)
            elif path.suffix in iac_ext and "terraform" in str(rel).lower() or name in (
                "deployment.yaml",
                "deployment.yml",
            ):
                categories["iac"].append(rel)
            elif path.suffix in {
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
                ".cpp",
                ".c",
                ".h",
            }:
                categories["source"].append(rel)
            else:
                categories["other"].append(rel)

        return categories
