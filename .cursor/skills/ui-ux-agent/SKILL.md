---
name: ui-ux-agent
description: UI/UX design for Bastion (Source Code Analyzer). Use when building or refining frontend screens, components, design tokens, or user flows for the security review web app.
---

# UI/UX Agent — Bastion v5

## Design idea: Review console

Bastion is a **console an engineer works in**, not a dashboard they look at. The job is:
start a review → watch it run → work through findings → decide on each one.
Every screen serves one of those four verbs.

v5 rebuilt the containers around that loop. It reads like an inbox — scopes, a dense
list, a reading pane, bulk selection, undo — but it is **not a mailbox** and the product
language never pretends otherwise: findings are findings, scopes are filters, dismissing
files nothing away.

| v4 | v5 |
|---|---|
| Sidebar rail on every screen | **No rail.** Two sticky chrome rows: global `.topbar` + per-screen `.contextbar` |
| Lane strip + filter row + master–detail | **Scope rail + list + reading pane**, one grid, only the panes scroll |
| Filters in a toolbar row | Filters are **scopes**: a permanent column with live counts |
| Decide one finding at a time | Row actions, pane actions, keystrokes and **bulk** — one `apply()` path |
| A decision was reversible but silent | **Undo toast** on every decision, single or bulk |
| `ai-verdict` was boolean-only | `accepted: null` **clears** a verdict — undo reaches "not yet decided" |
| Home was a card in a rail layout | **Composer**: one centred input, batch as a mode, one primary action |
| Search was a filter box | `⌘K` **palette** searches every scope, including dismissed |

## Principles

1. **Density over decoration** — tabular numerals, compact rows, no glow/gradient chrome
2. **Severity colour is structural** — one token set, used by dot, badge, bar, stat; never decorative
3. **Never hide state the API reports** — AI run status, skipped scanners, partial coverage
4. **Every dead end gets an exit** — errors carry the fix; empty states say what was *not* checked
5. **Honest coverage** — a clean result always states which engines did not run

## Layout

```
┌──────────────────────────────────────────────────────────────────┐
│ ▪Bastion  New review  Reviews  Settings      ● Ready  ☀ ☾        │ .topbar   (global)
├──────────────────────────────────────────────────────────────────┤
│ ← Reviews  payments-api  Completed · 78 files   12 of 49 decided │ .contextbar (per screen)
└──────────────────────────────────────────────────────────────────┘
```

The two rows are separate components on purpose: the context row is owned by the screen
and sticks at `top: var(--topbar-h)`, so page state never has to be threaded up the tree
into a layout component. Readiness lost its rail and lives in the top bar as a one-line
verdict that opens a popover; the full breakdown stays on Settings.

## Screens

| Route | Purpose | Key components |
|---|---|---|
| `/` | Start a review | `Composer` (centred input, batch as a mode), recent 6 |
| `/reviews` | All scans + batches, with totals | `stats`, two `table`s, `SeverityBar` |
| `/scan/[id]` | Live pipeline → review console | `ScanPipeline`, `ReviewConsole`, `ScanErrorPanel` |
| `/jobs/[id]` | Batch roll-up | `stats`, `SeverityBar`, worst-first table |
| `/settings` | Readiness + config | `ReadinessPanel`, `AiStatusPanel`, `ScannerPanel` |

## The review console (`ReviewConsole`)

```
 ai-banner        running / failed / N never reviewed          [Retry]
 coverage-strip   CHECKED ● Gitleaks 0 ● Semgrep not installed …
┌────────────┬──────────────────────┬────────────────────────────────┐
│ FINDINGS   │ ☐ filter…  49 · Needs review   Group  ⌘K  Keys  JSON  │
│ Needs rev. ├──────────────────────┼────────────────────────────────┤
│ Needs verd.│ ☐ ● title      path  │ severity · title · location    │
│ Decided    │ ☐ ● title   AI  path │ evidence → why → remediation   │
│ Dismissed  │ …                    │ → AI suggestion → provenance   │
│ All        │                      ├────────────────────────────────┤
│ CATEGORY…  │                      │ Accept a  Reject r  FP f   ‹ › │
│ SEVERITY…  │                      │                                │
└────────────┴──────────────────────┴────────────────────────────────┘
                     [ Dismissed 2 findings as false positives · Undo u ]
```

- **Scopes are the filter set** and are always on screen with live counts. A finding
  leaves `Needs review` once it has a decision and lands in `Decided`/`Dismissed` — both
  one click away. Nothing is ever deleted.
- **One `apply(items, kind)` path** serves row buttons, pane buttons, keystrokes and bulk.
  It resolves the successor *before* the write so the selection never jumps to the top,
  and it records a `revert` closure for the undo toast.
- Selection is `{ id, index }` state, not a ref: the index is the fallback when the
  finding drops out of the current scope. Never read a ref during render.
- The list is an **ARIA grid** (`grid`/`row`/`gridcell`), not a listbox — options may not
  contain interactive children and every row carries a checkbox and three action buttons.
- Keyboard: `j`/`k` move · `a`/`r` verdict · `f` false positive · `x` select · `u` undo ·
  `/` filter · `⌘K` palette · `?` help. Every decision advances.

## Theme

**Light is the default.** Dark is a first-class alternate on `html[data-theme="dark"]`.
An inline script in `layout.tsx` applies the stored choice before first paint; the OS
`prefers-color-scheme` is only the initial value when nothing is stored. `ThemeToggle`
reads the DOM attribute through `useSyncExternalStore` — never a `useState` + effect.

**Every semantic token carries a different value per theme.** Never reuse a dark hue on a
white canvas: the v3 severity set measured 3.24 / 2.38 / 1.89 / 2.32 on white. The two
sets share a hue ladder (358/25/42/152/216) so severity keeps one identity in both themes.

## Tokens (globals.css)

| Group | Tokens |
|---|---|
| Surface | `--canvas` `--surface` `--surface-raised` `--surface-hover` `--inset` `--field` |
| Line | `--line-soft` (1px hairline) `--line` `--line-control` (>= 3:1, control boundaries) |
| Ink | `--ink` `--ink-muted` `--ink-faint` (all >= 4.5:1 on every surface) |
| Accent | `--accent` `--accent-strong` `--accent-dim` `--accent-line` `--on-accent` |
| Severity | `--sev-critical` `--sev-high` `--sev-medium` `--sev-low` `--sev-info` |
| Status | `--ok` `--warn` `--bad` (same hue ladder as severity) |
| Wash | `--tint` — badge/callout tint strength, 10% light / 14% dark |
| Elevation | `--shadow-xs/sm/md/lg` `--shadow-up` `--scrim` (light uses shadow, dark uses line) |
| Shape | `--r-sm` (4px) `--r-md` (6px) `--r-lg` (8px) `--r-full` |
| Metrics | `--topbar-h` (2.875rem) `--contextbar-h` (2.625rem) |

Type: Inter 13px base, JetBrains Mono for paths, code, logs and ids. Tabular numerals
on every count.

Tailwind utilities still resolve through `@theme inline` (`text-muted`, `bg-bg-inset`, …).
Prefer the component classes below; reach for utilities only for one-off spacing.

## Primitives

| Class | Use |
|---|---|
| `.app` `.topbar` `.topbar-nav` `.contextbar` `.session` | App frame (two sticky chrome rows) |
| `.chip-button` `.popover` `.popover-host` | Bar-level control that opens a panel |
| `.view` `.view--wide` `.view--narrow` `.view-head` `.view-meta` | Page container, centred |
| `.card` `.card-head` `.card-title` `.card-sub` | Content block |
| `.btn` `.btn--primary/ghost/danger/ok/sm` | Actions |
| `.input` `.field` `.segmented` | Forms |
| `.badge badge--{severity\|ok\|warn\|bad\|accent\|neutral}` | Status |
| `.dot dot--{severity\|ok\|warn\|bad}` `.dot--pulse` | Inline state |
| `.table` `.table-link` `.table-sub` `.num` `.mono` | Lists |
| `.stats` `.stat` `.stat-value` `.stat--critical/high/ok` | Roll-ups |
| `.sevbar` `.sevcounts` | Severity distribution |
| `.callout callout--{bad\|warn\|ok\|accent}` | Diagnosed messages |
| `.workspace` `.console` `.console-panes` | Review console frame |
| `.scopes` `.scope` `.scope-count` | Scope rail (the filter set) |
| `.console-toolbar` `.console-search` `.console-count` `.token` | List toolbar + active filters |
| `.frow` `.frow-title` `.frow-path` `.frow-act` `.frow-check` | Finding row |
| `.reading` `.reading-inner` `.reading-sev` `.panel` | Reading pane |
| `.decisions` `.btn--decide` `.toast` | Decision bar + undo |
| `.palette` `.palette-row` | ⌘K search across every scope |
| `.composer` `.composer-input` `.btn--lg` | Start screen |
| `.qlist` `.qrow` | Batch repository queue |
| `.coverage-strip` | What ran / what did not |
| `.pipeline` `.log` `.progress` | Live scan |
| `.ai-card` `.ai-banner` `.meter` | AI triage |
| `.kbd` `.kbd-overlay` | Shortcuts |
| `.brand` `.brand-tile` `.brand-name` | Bastion mark + wordmark |
| `.theme-toggle` | Light/dark switch in the rail foot |

## Rules that keep lint green

- **Never call setState synchronously in an effect** (`react-hooks/set-state-in-effect`).
  Inline the promise in the effect with a `cancelled` flag; a named `load()` helper that
  setStates will be flagged even when async. Use a `nonce` counter for manual re-fetch.
- Derive state with `useMemo` instead of syncing it in an effect.
- **Never read `ref.current` during render** (`react-hooks/refs`). If a fallback value is
  needed while rendering, put it in state.
- In an effect cleanup, use a variable captured inside the effect, not `ref.current`.

## Self-enhancement log

- v2.0: workbench redesign — sidebar shell, category report, pipeline, tables
- v2.1: compact `FindingRow` list, wide detail pane
- v3.0: **Review console** — unified `/reviews`, batch roll-up, diagnosed errors, dismissed-as-filter,
  AI run banner, keyboard overlay, single-generation CSS (1310 → ~1200 lines, zero dead classes),
  severity colour unified on tokens (was Tailwind literals in badges)
- v5.0: **Structural rebuild.** Rail deleted; global top bar + per-screen context bar.
  Results rebuilt as scope rail → dense list → reading pane with row-level actions, bulk
  selection and an undo toast on every decision. `⌘K` palette searches every scope. Home
  became a centred composer, `/reviews`, `/jobs` and `/settings` went full width, and the
  batch repo table became a ranked queue. Backend: `ai-verdict` accepts `null` so undo
  can reach "not yet decided". Contrast re-measured in both themes (worst 4.68:1 light,
  4.68:1 dark; every UI boundary ≥ 3:1).
- v4.0: **Light-first re-skin + rebrand to Bastion** — white surfaces on a `#F7F8FA` canvas,
  `#E4E7EC` hairlines, single indigo accent, Inter/JetBrains Mono, shadow-based elevation,
  tightened radii. Dark rebuilt as a themed alternate rather than the only skin. Severity
  re-tuned per theme and verified numerically in the browser: 4.76:1 worst case in light,
  4.78:1 in dark. Blanket `prefers-reduced-motion`, inset focus ring on queue rows, and
  npm audit's bare dependency-chain reprs now read as prose.

### Lessons

- **A palette swap is not a re-skin.** Severity hues tuned for a dark canvas fail on white
  by 2–3x. Re-derive every semantic token per theme and measure, do not eyeball.
- **Translucent tints stack.** A `color-mix(..., transparent)` badge inside a tinted row
  composites twice and loses ~0.5 of its ratio. Measure the worst nesting, not the flat case.
- **Audit the rendered page, not the stylesheet.** Chrome returns `color(srgb ...)` for
  `color-mix()`, so a naive `rgb()` regex silently reports black backgrounds. Walk the
  ancestor chain and composite alpha properly.
- **Wait out transitions before measuring**, and be suspicious of HMR-stale CSS — force a
  full reload before trusting computed custom properties. Turbopack can serve a CSS chunk
  that is missing a rule you just added; touch the file and hard-navigate before believing
  a `display: block` you did not write.
- **Flipping `data-theme` at runtime does not give you trustworthy computed styles** in an
  automated tab — elements that existed before the flip report the old resolved values.
  Store the theme and reload, then measure.
- **A modal's `autoFocus` beats its own focus-trap effect.** React applies `autoFocus`
  during the commit, so a hook that records `document.activeElement` in `useEffect` records
  the dialog's own input and restores focus to nothing. Let the trap do the focusing.
- **Capture the focus-restore target once per opening.** StrictMode runs effects twice; an
  unguarded capture records the wrong element on the second run.
- **`requestAnimationFrame` does not fire in a backgrounded tab.** Anything a keyboard user
  depends on — focus restoration especially — must not be scheduled on it.
- **A retry that does not clear the error state looks broken.** `setError(null)` on every
  successful refetch, not only in the initial load.
