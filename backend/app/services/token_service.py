from backend.app.config import Settings


class TokenService:
    """Read GitLab token from .env (SCA_GITLAB_TOKEN)."""

    def _settings(self) -> Settings:
        return Settings()

    def get_token(self, _provider: str = "gitlab") -> str | None:
        raw = self._settings().gitlab_token
        if raw and raw.strip():
            return raw.strip()
        return None

    def has_token(self, _provider: str = "gitlab") -> bool:
        return self.get_token() is not None

    def list_status(self) -> list[dict[str, str | bool]]:
        return [{"provider": "gitlab", "configured": self.has_token()}]
