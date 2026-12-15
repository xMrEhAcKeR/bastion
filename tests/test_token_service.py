import pytest

from backend.app.services.token_service import TokenService


def test_reads_gitlab_token_from_env(monkeypatch):
    monkeypatch.setenv("SCA_GITLAB_TOKEN", "glpat-test-token")

    svc = TokenService()
    assert svc.has_token()
    assert svc.get_token() == "glpat-test-token"


def test_empty_token_treated_as_unconfigured(monkeypatch):
    monkeypatch.setenv("SCA_GITLAB_TOKEN", "   ")
    svc = TokenService()
    assert not svc.has_token()
