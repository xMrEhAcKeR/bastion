<h1 align="center">
  <img src="frontend/public/bastion-icon.svg" width="56" alt="" /><br />
  Bastion
</h1>

<p align="center">
  Local-first security review for self-hosted GitLab.<br />
  Clone a repository, run every installed scanner, and triage the results with a model that runs on your machine.
</p>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/images/console-dark.jpg" />
    <img src="docs/images/console-light.jpg" alt="The Bastion review console: a findings queue on the left and the selected finding with redacted evidence on the right" />
  </picture>
</p>

> Screenshots and recordings use synthetic demo repositories. No real project data is shown.

## What it does

- **Scans** a repository on your GitLab instance (public, or private with a personal access token) for hardcoded secrets, code vulnerabilities, and vulnerable dependencies.
- **Unifies** the output of Gitleaks, Semgrep, pip-audit, and npm audit into one findings list with severity, confidence, and remediation.
- **Triages locally**: a model served by Ollama reviews each finding and suggests a verdict. Nothing is applied until you accept it.
- **Shows its coverage**: every review lists which scanners ran, so a clean result is never mistaken for an unchecked one.
- **Exports** JSON or SARIF, carrying the scanner data plus only the decisions you confirmed.

## See it work

### Run a review

Paste a repository URL and watch each pipeline stage report in as it runs. The recording is shortened; this scan took about two and a half minutes.

![Starting a review and watching the pipeline run through to the findings console](docs/images/scan-live.gif)

### Triage from the keyboard

One key decides a finding and moves to the next: `a` accepts the model's suggestion, `r` rejects it, `f` dismisses a false positive, and `u` undoes the last decision. Press `?` for the full list.

![Accepting and rejecting AI suggestions with single keystrokes](docs/images/triage-keyboard.gif)

### Review many repositories at once

Batch mode scans several repositories in parallel and ranks them worst first, each with its own triage queue.

![Starting a batch review of three repositories and seeing the ranked summary](docs/images/batch-review.gif)

### A suggestion, not a verdict

The local model explains its reasoning next to the scanner's evidence. Secrets are redacted before anything is stored.

![A finding's detail pane showing the local AI review, its reasoning, and provenance](docs/images/ai-review.jpg)

### Know what was checked

| Every scan and batch on this machine | Scanner and model readiness |
|---|---|
| ![The reviews list with totals for scans, batches, and findings by severity](docs/images/reviews.jpg) | ![The settings page showing AI, scanner, and GitLab token readiness](docs/images/settings.jpg) |

## How it works

```mermaid
flowchart LR
    A[Repository URL] --> B[Shallow clone]
    B --> C[Index files]
    C --> D[Gitleaks<br/>secrets]
    C --> E[Semgrep<br/>SAST]
    C --> F[pip-audit / npm audit<br/>dependencies]
    D --> G[Normalize<br/>and dedupe]
    E --> G
    F --> G
    G --> H[Local AI review<br/>Ollama]
    H --> I[(SQLite)]
    I --> J[Review console]
    J --> K[JSON / SARIF export]
```

A FastAPI backend orchestrates the scanners and stores results in SQLite. A Next.js frontend presents the review console and follows scan progress over a WebSocket. See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Prerequisites

- Python 3.12+
- Node.js 20+
- Git
- [Ollama](https://ollama.com) with the review model pulled (required for every scan):
  ```bash
  ollama pull qwen2.5-coder:7b
  ```
- Scanners, installed on the host:
  ```bash
  brew install gitleaks semgrep
  pip install pip-audit
  ```

## Quick start

```bash
make install
make dev
```

Open http://localhost:3000. The backend runs on port **8001** and the frontend proxies to it.

Point Bastion at your GitLab host in `.env` (add a token for private repositories), then restart:

```bash
cp .env.example .env
# Edit .env — set SCA_GITLAB_HOST=gitlab.your-company.com and SCA_GITLAB_TOKEN=glpat-...
make dev
```

Bastion only clones from the host set in `SCA_GITLAB_HOST`. Model and Ollama settings are described in [docs/AI_TRIAGE.md](docs/AI_TRIAGE.md).

## API

| Endpoint | Method | Description |
|----------|--------|-------------|
| `/api/scans` | POST | Start a scan |
| `/api/scans` | GET | List recent scans |
| `/api/scans/{id}` | GET | Scan detail + findings |
| `/api/ws/scans/{id}` | WS | Live progress |
| `/api/scans/{id}/export/json` | GET | JSON export |
| `/api/scans/{id}/export/sarif` | GET | SARIF export |
| `/api/scans/{id}/triage` | POST | Run local AI review |
| `/api/jobs` | POST | Start a batch review |
| `/api/jobs` | GET | List batch reviews |
| `/api/jobs/{id}` | GET | Batch detail + per-repo status |
| `/api/findings/false-positive` | POST | Mark or reopen a false positive |
| `/api/findings/{id}/ai-verdict` | POST | Accept, reject, or clear an AI suggestion |
| `/api/tokens` | GET | Token status (from `.env`) |
| `/api/scanners` | GET | Scanner availability |
| `/api/ai/status` | GET | Ollama / AI review readiness |
| `/api/stats/overview` | GET | Activity + severity trends |
| `/api/database/clear` | POST | Delete local scans and clones |
| `/health` | GET | Health check |

## Development

```bash
make test          # Run all tests
make scan-test     # Run scan pipeline tests
cd frontend && npm run lint && npm run build
```

## GitLab CI

Pipelines run on merge requests and the default branch (see [`.gitlab-ci.yml`](.gitlab-ci.yml)):

| Job | Checks |
|-----|--------|
| `backend:test` | Python test suite (`pytest`) with in-memory SQLite |
| `frontend:lint` | ESLint |
| `frontend:build` | Next.js production build |

Merge requests use the [default MR template](.gitlab/merge_request_templates/Default.md). Use conventional commits (`feat:`, `fix:`, `chore:`) and reference issues with `#123`.

To run the same checks locally before pushing:

```bash
SCA_DATABASE_URL='sqlite+aiosqlite:///:memory:' make test
cd frontend && npm run lint && BACKEND_URL=http://127.0.0.1:8001 npm run build
```

## Security

- The GitLab token is read from `.env` (`SCA_GITLAB_TOKEN`) and never written to SQLite or logs
- Secret snippets are redacted before persistence
- Repositories, findings, and the AI review all stay on your machine
- Scanner versions are pinned in `backend/scanners/versions.lock`

## More

- [Architecture](docs/ARCHITECTURE.md)
- [AI triage](docs/AI_TRIAGE.md)
- [Roadmap](docs/ROADMAP.md)
- [Agent orchestration](AGENTS.md)
