# Architecture

## Overview

Local-first security review tool: FastAPI backend orchestrates OSS scanners; Next.js frontend presents findings.

## Components

| Component | Path | Role |
|-----------|------|------|
| API | `backend/app/main.py` | FastAPI entry |
| Orchestrator | `backend/app/services/scan_orchestrator.py` | Pipeline coordinator |
| Git | `backend/app/services/git_service.py` | Clone + index |
| Scanners | `backend/app/scanners/` | Gitleaks, Semgrep, pip/npm audit |
| Storage | `backend/app/db/` | SQLite |
| UI | `frontend/src/` | Next.js dashboard |

## Scan Pipeline

1. Clone (shallow, token auth for private repos)
2. Index files by category
3. Run scanners in sequence
4. Normalize + dedupe findings
5. Persist to SQLite

## Security

- Tokens stored in OS keychain via `keyring`
- Secrets redacted in snippets before persistence
- No tokens in logs or database
