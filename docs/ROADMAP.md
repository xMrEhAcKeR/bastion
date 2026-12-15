# Roadmap

## v1 MVP — shipped

- [x] Public + private repo scan (gitlab.example.com only)
- [x] Gitleaks + Semgrep + dependency audit
- [x] Results dashboard with filters
- [x] False-positive feedback
- [x] JSON + SARIF export
- [x] `.env` token configuration (`SCA_GITLAB_TOKEN`)
- [x] Self-hosted GitLab URL support (gitlab.example.com)

## v1.1 — Trust & coverage (in progress)

Coordinated sprint across Concept / Backend / UI agents.

- [x] Scanner coverage API (`GET /api/scanners`)
- [x] UI scanner status panel (Trust pillar)
- [x] Clean scan empty state (0 findings)
- [ ] Scan diff (compare two commits)
- [x] Scan history trends on home
- [ ] Pre-commit hook generator from findings

## v1.3 — Local AI triage (Phase 1 shipped)

- [x] Ollama integration (off by default, localhost only)
- [x] AI verdict: FP suggestion + context-aware severity
- [x] Human confirm before applying dismiss / severity change
- [x] `GET /api/ai/status` + Settings status panel
- [x] `POST /api/scans/{id}/triage` manual review
- [x] Preserve `original_severity`; export reflects user-confirmed state only
- [ ] Pipeline auto-triage after normalize (Phase 2)

See [docs/AI_TRIAGE.md](docs/AI_TRIAGE.md) for team deployment.

## v1.2

- [ ] Custom Semgrep rule packs
- [ ] IaC scanner (Checkov / Terraform rules)
- [ ] TruffleHog corroboration for secrets

## v2

- [ ] CLI (`sca scan <url>`)
- [ ] GitLab CI template
- [ ] Policy profiles (severity thresholds)
- [ ] ~~Optional local LLM triage~~ → moved to **v1.3** (see above)

## Agent coordination log

| Sprint | Concept | Backend | UI |
|--------|---------|---------|-----|
| v1 MVP | Scope lock | Pipeline + scanners | Calm dashboard |
| v1.1 | Trust pillar | `/api/scanners`, `/api/stats/overview`, scan metadata | Coverage panel, stats, run summary |
| v1.3 | AI triage (planned) | Ollama client, triage API, verdict schema | Review UI, AI badges, Settings |
