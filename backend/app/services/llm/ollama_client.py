import json
import re

import httpx

from backend.app.config import settings


class OllamaError(Exception):
    pass


def _model_matches(available: str, requested: str) -> bool:
    """Ollama tags may include :latest or full digest suffixes."""
    a = available.split(":")[0]
    r = requested.split(":")[0]
    return available == requested or available.startswith(f"{requested}") or a == r


def _extract_ollama_error(resp: httpx.Response) -> str:
    try:
        body = resp.json()
        if isinstance(body, dict) and body.get("error"):
            return str(body["error"])
    except Exception:
        pass
    text = resp.text.strip()
    if text:
        return text[:500]
    return f"Ollama HTTP {resp.status_code}"


async def _probe_model(client: httpx.AsyncClient, base: str, model: str) -> tuple[bool, str]:
    """Verify the model can actually run (tags alone are not enough)."""
    try:
        resp = await client.post(
            f"{base}/api/generate",
            json={
                "model": model,
                "prompt": "OK",
                "stream": False,
                "options": {"num_predict": 1},
            },
        )
        if resp.status_code == 200:
            return True, f"Ollama ready — model {model} responding"
        return False, _extract_ollama_error(resp)
    except httpx.HTTPError as exc:
        return False, f"Ollama probe failed: {exc}"


async def ensure_ai_ready() -> None:
    """Raise ValueError if local AI is not available for scanning."""
    status = await check_ollama_status()
    if not status["enabled"]:
        raise ValueError(status["message"])
    if not status["reachable"] or not status["model_ready"]:
        raise ValueError(status["message"])


async def check_ollama_status() -> dict:
    """Return AI/Ollama readiness for GET /api/ai/status."""
    model = settings.ollama_model
    enabled = settings.ai_triage_enabled
    base = settings.ollama_base_url.rstrip("/")

    if not enabled:
        return {
            "enabled": False,
            "reachable": False,
            "model": model,
            "model_ready": False,
            "message": "AI review is required. Ensure Ollama is running and SCA_OLLAMA_MODEL is set.",
        }

    try:
        async with httpx.AsyncClient(timeout=settings.ollama_timeout_seconds) as client:
            resp = await client.get(f"{base}/api/tags")
            resp.raise_for_status()
            tags = resp.json().get("models", [])
            names = [m.get("name", "") for m in tags]
            pulled = any(_model_matches(n, model) for n in names)
            if not pulled:
                return {
                    "enabled": True,
                    "reachable": True,
                    "model": model,
                    "model_ready": False,
                    "message": f"Model '{model}' not pulled. Run: ollama pull {model}",
                }

            ready, probe_msg = await _probe_model(client, base, model)
            if not ready:
                hint = (
                    " If you installed via Homebrew, reinstall the desktop app from "
                    "https://ollama.com/download instead."
                )
                if "llama-server" in probe_msg.lower():
                    probe_msg += hint
                return {
                    "enabled": True,
                    "reachable": True,
                    "model": model,
                    "model_ready": False,
                    "message": probe_msg,
                }

            return {
                "enabled": True,
                "reachable": True,
                "model": model,
                "model_ready": True,
                "message": probe_msg,
            }
    except httpx.HTTPError:
        return {
            "enabled": True,
            "reachable": False,
            "model": model,
            "model_ready": False,
            "message": f"Cannot reach Ollama at {base}. Install from https://ollama.com",
        }


async def chat_json(system: str, user: str) -> dict:
    """Request a JSON object from Ollama chat API."""
    base = settings.ollama_base_url.rstrip("/")
    payload = {
        "model": settings.ollama_model,
        "messages": [
            {"role": "system", "content": system},
            {"role": "user", "content": user},
        ],
        "stream": False,
        "format": "json",
        "options": {"temperature": 0.1},
    }

    try:
        async with httpx.AsyncClient(timeout=settings.ollama_request_timeout_seconds) as client:
            resp = await client.post(f"{base}/api/chat", json=payload)
            if resp.status_code >= 400:
                raise OllamaError(_extract_ollama_error(resp))
            content = resp.json().get("message", {}).get("content", "")
            return _parse_json_content(content)
    except httpx.HTTPError as exc:
        raise OllamaError(f"Ollama request failed: {exc}") from exc


def _parse_json_content(content: str) -> dict:
    content = content.strip()
    if not content:
        raise OllamaError("Empty response from model")
    try:
        return json.loads(content)
    except json.JSONDecodeError:
        match = re.search(r"\{[\s\S]*\}", content)
        if match:
            return json.loads(match.group(0))
        raise OllamaError("Model did not return valid JSON") from None
