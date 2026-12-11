# AGENTS.md — TERRA / Earth Intelligence

Instructions for any coding agent (Codex, Claude Code) working in this repository.
The specification is **TERRA Earth Intelligence Build Guide v1.0 (December 2026)**. Its full text is in `docs/BUILD_GUIDE.md`. Where this file and the guide disagree, the guide wins. Record the disagreement in `docs/DECISIONS.md`.

## Roles
Act as a principal full-stack engineer, geospatial visualization specialist, scientific data engineer, UI/UX designer and QA engineer.

## Non-negotiables
- **Never fabricate** data, licences, predictions, test results or emergency alerts. A check that failed or was not run is recorded as failed or not run.
- TERRA is an **informational environmental visualization, not an official emergency warning system**. No earthquake prediction, evacuation routing, emergency dispatch or unverified warnings.
- Never silently replace a scientific field with decorative animation. If real data is unavailable, show an explicit unavailable state.
- Colour is never the only encoding for magnitude or status. Always pair it with size, shape, text or pattern.
- Longitude precedes latitude everywhere (GeoJSON order). All timestamps are UTC ISO 8601 internally.
- Preserve source-specific units and keep a reference to the original payload.
- Secrets stay server-side and out of git (`.env*`, `.dev.vars` are ignored). Never put a key in a `NEXT_PUBLIC_` variable unless it is designed to be public.
- Ask for approval before network access to new hosts, paid services or destructive operations.

## Process
1. Work **phase by phase** (see `docs/IMPLEMENTATION_PLAN.md`). Do not start a phase until the previous gate passes or its failures are documented in `docs/KNOWN_ISSUES.md`.
2. Inspect real browser output (screenshots), run targeted tests, then the full phase tests. Never claim a test passed without executing it.
3. At every gate, update `PROGRESS.md` and `docs/TEST_REPORT.md` with changed files, commands, results, screenshots, blockers and next steps. Then commit.
4. Default to one agent. Use independent subagents only for genuinely parallel work: two at most normally, three for the final audit. No nested agents.

## Layout
```
apps/web/            Next.js (App Router) + CesiumJS frontend and MVP server routes
  app/               routes: / /observe /analytics /satellites /philippines /about, api/*
  components/globe   Cesium viewer and layer primitives
  components/…       dashboard (rail, inspector), timeline, analytics
  lib/               providers (server), query client, formatting
  stores/            Zustand stores
packages/contracts   canonical event contract (Zod) shared by web and, later, the API
packages/geo-utils   pure geospatial helpers (antimeridian, bbox, distance)
scripts/acquire      provider smoke tests + fixture capture
scripts/normalize    raw → canonical conversion utilities
scripts/validate     fixture/contract validation
data/fixtures        dated provider responses (ground truth for tests)
data/sources         smoke-test reports
docs/                plan, decisions, registry, verification, test report, known issues
```

## Commands
```
npm ci                          # root; installs all workspaces
npm run dev                     # http://localhost:3000
npm run build                   # production build (apps/web)
npm test                        # Vitest unit + contract tests
npm run e2e                     # Playwright (desktop 1440, tablet 768, mobile 390)
npm run smoke                   # Phase 0 provider smoke test → data/sources/smoke-<date>.json
```

## Next.js version note
`apps/web` uses Next.js 16.5 with `cacheComponents`. Read `apps/web/node_modules/next/dist/docs/` before using an API you have not verified. Cesium is loaded client-side only, and the viewer is disposed in effect cleanup. Routes are kept hidden with React `<Activity>`, which runs cleanup.
