---
name: backend-security-agent
description: Backend and security analysis for Source Code Analyzer. Use when implementing scanners, git clone, API, normalization, or accuracy tuning.
---

# Backend / Security Analyst Agent

## Accuracy strategy

- Multi-engine corroboration: secrets `confirmed` when 2+ scanners agree
- Snippet redaction before persistence (`AKIA****XY12`)
- Dedupe by `(file, line, rule_id)`
- Fixture-based regression tests in `tests/fixtures/vulnerable-repo/`

## Scanner adapters

| Scanner | Binary | Category |
|---------|--------|----------|
| Gitleaks | `gitleaks` | Secrets |
| Semgrep | `semgrep` | SAST |
| pip-audit | `pip-audit` | Python deps |
| npm audit | `npm` | Node deps |

Registry: `backend/app/services/scanner_registry.py`  
Pin versions: `backend/scanners/versions.lock`

## Key modules

- `git_service.py` — clone, self-hosted GitLab oauth2 token, URL normalize
- `scan_orchestrator.py` — pipeline coordinator
- `scanner_registry.py` — shared scanner list + `GET /api/scanners`
- `token_service.py` — reads `SCA_GITLAB_TOKEN` from `.env`
- `stats_service.py` — aggregate scan/finding stats for home dashboard
- `normalizer.py` — dedupe + confidence upgrade
- `export_service.py` — JSON + SARIF

## Security rules

- Tokens from `.env` only (`SCA_*_TOKEN`) — never SQLite, logs, or API responses
- Strip tokens from git error messages
- `.env` gitignored; ship `.env.example` only
- Never log or persist raw secrets from findings

## GitLab auth (gitlab.example.com only)

- HTTPS clone: `oauth2:TOKEN@gitlab.example.com`
- SSH: `git@gitlab.example.com:group/project.git`

## v1.3 — Local AI triage (planned)

### Architecture

```
scanners → normalize → [optional] ai_triage → persist → UI review
```

| Module (planned) | Responsibility |
|------------------|----------------|
| `services/llm/ollama_client.py` | Health check, chat completion via Ollama HTTP API |
| `services/ai_triage_service.py` | Batch findings, parse structured JSON verdicts |
| `services/context_builder.py` | Repo profile + redacted code context per finding |
| `scanner_registry.py` pattern | `GET /api/ai/status` mirrors scanner availability |

### Config (`.env`)

```env
SCA_AI_TRIAGE_ENABLED=false
SCA_OLLAMA_BASE_URL=http://127.0.0.1:11434
SCA_OLLAMA_MODEL=qwen2.5-coder:7b
SCA_AI_AUTO_APPLY=false          # never true for critical secrets in v1
```

No new pip deps — use existing `httpx` for Ollama REST.

### Finding schema extensions

| Field | Purpose |
|-------|---------|
| `original_severity` | Scanner-assigned severity (immutable) |
| `ai_triage` | `{ verdict, suggested_severity, reasoning, model, triaged_at }` |
| `ai_verdict_accepted` | User accepted/rejected AI suggestion |

### Prompt contract (structured JSON output)

```json
{
  "verdict": "keep|dismiss|needs_review",
  "suggested_severity": "critical|high|medium|low|info",
  "confidence": 0.85,
  "reasoning": "One sentence, no secrets echoed"
}
```

### Phase 3 — Repo context (shipped v1.4)

Each triage prompt includes structured repo visibility so the model can map findings accurately:

| Section | Purpose |
|---------|---------|
| **Repository map** | URL, branch, files indexed, language breakdown, stack markers |
| **Directory tree** | Bounded depth-3 tree (skips `node_modules`, `.git`, etc.) |
| **README excerpt** | Project intent (redacted, max 40 lines) |
| **Finding location** | Path role (source/test/infra/config), same-directory files |
| **Sibling findings** | Other findings in the same file |
| **Code context** | Full file if ≤250 lines, else ±20 line window (redacted) |
| **Related files** | Local import targets (up to 2 excerpts) |

Prompts are capped at ~14k chars; code is always redacted before send.

### Context sent to model (per finding)

### Safety rules

- **Never** send raw secrets to the model — redact before prompt build
- **Never** auto-dismiss `confidence=confirmed` + `category=secret` in v1
- **Never** log prompts or model responses containing code
- Cap batch size; timeout per finding; skip on Ollama failure (scan still succeeds)
- Regression tests: fixture repo recall must not drop after triage enabled

### Recommended local models (free via Ollama)

| Model | Use case |
|-------|----------|
| `qwen2.5-coder:7b` | Best code/context understanding |
| `llama3.2:3b` | Fast triage, lower RAM |
| `mistral:7b` | General reasoning fallback |

### API (planned)

| Endpoint | Method | Description |
|----------|--------|-------------|
| `/api/ai/status` | GET | Ollama reachable, model pulled |
| `/api/scans/{id}/triage` | POST | Run triage on completed scan |
| `/api/findings/{id}/ai-verdict` | POST | Accept/reject AI suggestion |

## UI coordination (v1.1+)

Backend exposes data **before** UI consumes it:

| API | UI component | Purpose |
|-----|--------------|---------|
| `GET /api/scanners` | `ScannerCoverage` | Pre-scan trust: what's installed |
| `GET /api/stats/overview` | `ScanStatsOverview` | Home activity + severity trends |
| `ScanDetail.scanner_results` | `ScanRunSummary` | Post-scan: which scanners ran, finding counts |
| `ScanDetail.duration_seconds` | `ScanRunSummary` | Scan timing trust signal |
| `ScanDetail.files_indexed` | `ScanRunSummary` | Coverage scope indicator |

## Concept coordination (v1.1)

- Expose scanner availability **before** UI builds coverage panel
- Skip missing scanners gracefully; log in progress stream
- `get_scan` must `await _to_detail()` (async)

## Self-enhancement log

- v0.1: Gitleaks, Semgrep, dependency audit adapters
- v0.2: `.env` tokens replace keychain/file storage
- v0.2: Self-hosted GitLab URL normalize + oauth2 injection
- v0.4: GitHub removed — Self-hosted GitLab (`SCA_GITLAB_HOST`) only
- v0.5: `scan_meta` JSON (duration, files_indexed, scanner_results); clone cleanup after scan; `GET /api/stats/overview`
- v0.5: v1.3 Phase 1 shipped — Ollama client, triage API, manual review UI
- v0.6: v1.4 repo context — `RepoMap` + path role + full-file/sibling/related-file prompts
