# Local AI Triage — Team Deployment

Bastion Phase 1 uses **[Ollama](https://ollama.com)** for local AI review. No cloud APIs, no new Python dependencies.

## Why Ollama for the team

| Criteria | Ollama |
|----------|--------|
| Cost | Free |
| Privacy | Code stays on your network |
| Install | Single binary (macOS/Linux/Windows) |
| Team consistency | Pin one model in `.env` |
| Future deploy | Docker image `ollama/ollama` on internal host |

Alternative backends (llama.cpp server, MLX) can be added later; Ollama is the team standard for Phase 1.

## Developer setup

1. Install Ollama: https://ollama.com/download
2. Pull the team model:

```bash
ollama pull qwen2.5-coder:7b
```

3. Enable in `.env`:

```env
SCA_AI_TRIAGE_ENABLED=true
SCA_OLLAMA_BASE_URL=http://127.0.0.1:11434
SCA_OLLAMA_MODEL=qwen2.5-coder:7b
```

4. Restart Bastion: `make dev`
5. Open **Settings** — confirm "Local AI triage" shows **Ready**
6. Complete a scan → click **Run AI review** on results

## Shared Ollama server (team deploy)

Point all Bastion instances at one internal host:

```env
SCA_OLLAMA_BASE_URL=http://ollama.internal.example.com:11434
SCA_OLLAMA_MODEL=qwen2.5-coder:7b
```

Run Ollama via Docker:

```bash
docker run -d -v ollama:/root/.ollama -p 11434:11434 --name ollama ollama/ollama
docker exec -it ollama ollama pull qwen2.5-coder:7b
```

## Workflow

1. Scanners produce findings with `original_severity`
2. User clicks **Run AI review** (manual — Phase 1)
3. Model suggests: keep / dismiss / needs_review + adjusted severity
4. User **Accept** or **Reject** each suggestion
5. Export JSON/SARIF uses confirmed severities; dismissed findings excluded

## Safety defaults

- AI triage **disabled** unless `SCA_AI_TRIAGE_ENABLED=true`
- Confirmed secrets **cannot** be auto-dismissed by AI
- Snippets are **redacted** before sending to the model
- Prompts and responses are **not logged**

## Context structure (what the model sees)

Each finding is triaged with **full repo visibility** within local model limits. Context is built once per scan run, then enriched per finding.

```
┌─────────────────────────────────────────────────────────┐
│ REPOSITORY MAP (once per triage run)                    │
│  • URL, branch, files indexed                           │
│  • Directory tree (depth 3, skips node_modules/.git)    │
│  • Language/extension breakdown                         │
│  • Stack markers (package.json, go.mod, Dockerfile…)    │
│  • Config/infra files present                           │
│  • README excerpt (redacted)                            │
├─────────────────────────────────────────────────────────┤
│ FINDING LOCATION (per finding)                          │
│  • Path role: source | test_or_fixture | infra | config│
│  • Same-directory file listing                          │
│  • Other findings in the same file                      │
├─────────────────────────────────────────────────────────┤
│ CODE CONTEXT (per finding, redacted)                    │
│  • Scanner snippet                                      │
│  • Full file if ≤250 lines, else ±20 line window      │
│  • Related local imports (up to 2 file excerpts)        │
└─────────────────────────────────────────────────────────┘
```

Implementation: `backend/app/services/context_builder.py`  
Models: `backend/app/models/ai_context.py`

Prompts are capped at ~14k characters. The repo clone is re-used for the entire triage batch (not re-built per finding).

## API

| Endpoint | Description |
|----------|-------------|
| `GET /api/ai/status` | Ollama reachable, model ready |
| `POST /api/scans/{id}/triage` | Run AI on pending findings (max 50/run) |
| `POST /api/findings/{id}/ai-verdict` | `{ "accepted": true \| false }` |

## Recommended models

| Model | RAM | Notes |
|-------|-----|-------|
| `qwen2.5-coder:7b` | ~8 GB | **Team default** — best code context |
| `llama3.2:3b` | ~4 GB | Faster, lighter laptops |
| `mistral:7b` | ~8 GB | Fallback |

## Phase 2 (not yet shipped)

Optional auto-triage in the scan pipeline after normalize when enabled in `.env`.

## Troubleshooting

### Settings shows "Not ready" or Run AI review fails

Bastion probes Ollama with a real generate request — listing the model in `ollama list` is not enough.

**`llama-server binary not found` (common on Homebrew installs)**

Homebrew's Ollama package is often missing the inference binary. Fix:

1. Stop Homebrew Ollama: `brew services stop ollama` (or `pkill ollama`)
2. Install the **desktop app** from https://ollama.com/download
3. Pull the model again: `ollama pull qwen2.5-coder:7b`
4. Verify: `curl http://127.0.0.1:11434/api/generate -d '{"model":"qwen2.5-coder:7b","prompt":"OK","stream":false}'`
5. Restart Bastion backend after `.env` changes

**Cannot reach Ollama**

Ensure Ollama is running (`ollama serve` or the menu-bar app). Check `SCA_OLLAMA_BASE_URL` matches where Ollama listens (default `http://127.0.0.1:11434`).

**Model not pulled**

Run `ollama pull qwen2.5-coder:7b` (or whatever `SCA_OLLAMA_MODEL` is set to).
