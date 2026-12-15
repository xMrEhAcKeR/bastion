---
name: concept-agent
description: Product concept and roadmap for Source Code Analyzer. Use when prioritizing features, defining acceptance criteria, or planning milestones.
---

# Concept Development Agent

## Product identity — Bastion

**Name:** Bastion — the fortified position you review code from (star-fort metaphor; calm, not alarmist)

**Tagline:** See beneath the surface

**Logo:** Angular hexagonal bastion silhouette with a verification check (`BastionLogo`, `public/bastion-icon.svg`)

**Scope:** Self-hosted GitLab (`SCA_GITLAB_HOST`) only; local-first; tokens in `.env`

## Product vision

Local-first security review: paste a Git URL, get prioritized findings for secrets, vulnerabilities, and misconfigurations.

## Pillars

1. **Trust** — transparent scanner sources, confidence levels, coverage visibility, no alarmist UI
2. **Actionability** — every finding has remediation; export for tickets
3. **Local privacy** — code never leaves the machine; tokens in `.env` only
4. **Iterative depth** — secrets + deps first, expand SAST/IaC

## v1 acceptance criteria — shipped

- [x] Scan public and private repos on gitlab.example.com
- [x] Surface secrets, SAST, and dependency findings
- [x] Show severity + confidence on every finding
- [x] Allow false-positive marking
- [x] Export JSON and SARIF
- [x] `.env` token configuration

## v1.3 sprint — Local AI triage (planned)

**Goal:** Use a **local, free** model (via Ollama) to suggest false-positive dismissal and context-aware severity — without sending code to the cloud.

### Product principles

1. **Off by default** — explicit opt-in in Settings; graceful skip if Ollama unavailable
2. **AI suggests, human confirms** — default mode; never silently hide critical secret findings
3. **Preserve scanner truth** — store `original_severity`; AI produces `suggested_severity` + reasoning
4. **Trust over magic** — show model name, verdict, and short rationale on every AI-triaged finding
5. **Local privacy unchanged** — Ollama on localhost only; no cloud API keys

### Acceptance criteria (v1.3)

| # | Criterion | Owner |
|---|-----------|-------|
| 1 | Detect Ollama + model availability (`GET /api/ai/status`) | Backend |
| 2 | Optional triage step after normalize (config flag) | Backend |
| 3 | Per-finding AI verdict: keep / dismiss / needs_review + severity + reasoning | Backend |
| 4 | User can accept or reject AI suggestion per finding or in bulk | UI |
| 5 | Settings: enable triage, model name, connection test | UI |
| 6 | FP rate on fixture set improves; secrets recall ≥ 95% unchanged | Backend |

### Success metrics (add to v1.3)

| Metric | Target |
|--------|--------|
| FP rate after AI triage (fixture) | < 5% (user-confirmed) |
| Secrets recall | ≥ 95% (no auto-dismiss of confirmed secrets) |
| Triage latency (~20 findings, 7B local) | < 90s |
| Cloud data egress | 0 |

### Phased rollout

| Phase | Scope | Ship when |
|-------|--------|-----------|
| **1 — Manual** | `POST /api/scans/{id}/triage`; user clicks "Run AI review" on results | First |
| **2 — Pipeline** | Optional auto-triage after normalize (`SCA_AI_TRIAGE_ENABLED`) | After Phase 1 validated |
| **3 — Repo context** | Inject repo profile (paths, languages, README summary) into prompts | **Shipped (v1.4)** |

## v1.1 sprint — Trust & coverage (current)

**Concept owner deliverables:** prioritize trust signals before new scanners.

| # | Criterion | Owner | Status |
|---|-----------|-------|--------|
| 1 | User sees which scanners ran / are missing | Backend + UI | Done |
| 2 | Zero-finding scan explained honestly | UI | Done |
| 3 | Self-hosted GitLab URL accepted | Backend + UI | Done |
| 4 | Scan history trends | UI | Backlog |
| 5 | Scan diff between commits | Backend | Backlog |

## Success metrics

| Metric | Target |
|--------|--------|
| Secrets recall (fixture) | ≥ 95% |
| False positive rate | < 10% |
| Scan time (~500 files) | < 2 min |
| Token leakage | 0 |

## Coordination notes

- **Backend handoff:** expose `GET /api/scanners` before UI builds coverage panel
- **UI handoff:** use `ScannerCoverage` on home (compact), scan page (full), results footer
- **Never claim 100% accuracy** — empty scan ≠ secure, means "nothing detected by installed scanners"

## Self-enhancement log

- v0.1: MVP scope locked — three scanner layers + export + FP feedback
- v0.1: Accuracy honesty — confidence tiers, not "100% accurate" claims
- v0.2: Pivot tokens to `.env`; self-hosted GitLab is first-class
- v0.3: v1.1 sprint "Trust & coverage" — scanner transparency before new features
- v0.4: Product named **Bastion** — brand, logo, self-hosted GitLab-only scope
- v0.5: v1.3 Phase 1 shipped — local Ollama triage, human confirm, team deploy guide
- v0.6: v1.4 Phase 3 — structured repo context (tree, path role, full-file/siblings) for AI triage
