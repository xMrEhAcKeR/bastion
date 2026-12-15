# Source Code Analyzer — Agent Orchestration

Three specialized agents develop this product. Each owns a domain and updates its skill after every sprint.

## Agents

| Agent | Skill | Owns |
|-------|-------|------|
| **Concept** | [`.cursor/skills/concept-agent/`](.cursor/skills/concept-agent/) | Vision, roadmap, acceptance criteria, prioritization |
| **UI/UX** | [`.cursor/skills/ui-ux-agent/`](.cursor/skills/ui-ux-agent/) | Design system, screens, interaction patterns |
| **Backend / Security** | [`.cursor/skills/backend-security-agent/`](.cursor/skills/backend-security-agent/) | Pipeline, scanners, API, accuracy, tests |

## Workflow

```
Concept Agent  →  defines acceptance criteria & sprint scope
       ↓
Backend Agent  →  implements API + scan pipeline
       ↓
UI Agent       →  builds screens against API contract
       ↓
All agents     →  update skills + ROADMAP with lessons learned
```

## Current sprint: v1.1 Trust & coverage

**Goal:** Users understand what the tool checked and what it could not.

| Acceptance criterion | Backend | UI |
|---------------------|---------|-----|
| Scanner availability exposed | `GET /api/scanners` | `ScannerCoverage` component |
| Clean scan communicated honestly | — | `EmptyScanResult` with coverage note |
| Self-hosted GitLab only | URL normalize + oauth2 token | GitLab host badge + URL validation |
| Tokens via `.env` only | `SCA_*_TOKEN` in config | Settings shows .env instructions |

## API contract

| Endpoint | Method | Description |
|----------|--------|-------------|
| `/api/scans` | POST | Start scan |
| `/api/jobs` | POST | Start a batch review |
| `/api/jobs` | GET | List batch reviews |
| `/api/jobs/{id}` | GET | Batch detail + per-repo status |
| `/api/scans` | GET | List recent scans |
| `/api/scans/{id}` | GET | Scan detail + findings |
| `/api/ws/scans/{id}` | WS | Live progress |
| `/api/scans/{id}/export/json` | GET | JSON export |
| `/api/scans/{id}/export/sarif` | GET | SARIF export |
| `/api/tokens` | GET | Token status (from `.env`) |
| `/api/scanners` | GET | Scanner availability |
| `/api/stats/overview` | GET | Scan activity + finding trends |
| `/health` | GET | Health check |

## Configuration

Tokens in project root `.env` (see `.env.example`):

```env
SCA_GITLAB_TOKEN=glpat-...
```

Restart backend after editing.

## Running locally

```bash
make install
make dev
```

Open http://localhost:3000 (backend on :8001, proxied by frontend).

## Docs

- [Architecture](docs/ARCHITECTURE.md)
- [Roadmap](docs/ROADMAP.md)
