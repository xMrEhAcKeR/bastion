from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_prefix="SCA_", env_file=".env", extra="ignore")

    app_name: str = "Bastion"
    debug: bool = False
    database_url: str = "sqlite+aiosqlite:///./data/scans.db"
    clone_dir: Path = Path("./data/clones")
    clone_ttl_hours: int = 24
    max_clone_depth: int = 1
    cors_origins: list[str] = ["http://localhost:3000", "http://127.0.0.1:3000"]
    cors_origin_regex: str = r"http://(localhost|127\.0\.0\.1)(:\d+)?"

    gitlab_host: str = "gitlab.example.com"
    gitlab_token: str | None = None

    ai_triage_enabled: bool = True
    batch_concurrency: int = 2
    ollama_base_url: str = "http://127.0.0.1:11434"
    ollama_model: str = "qwen2.5-coder:7b"
    ollama_timeout_seconds: float = 5.0
    ollama_request_timeout_seconds: float = 120.0


settings = Settings()

settings.clone_dir.mkdir(parents=True, exist_ok=True)
Path("./data").mkdir(parents=True, exist_ok=True)
