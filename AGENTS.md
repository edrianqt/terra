# TERRA contributor instructions

Read docs/BUILD_GUIDE.md (spec; it wins over this file) and docs/IMPLEMENTATION_PLAN.md before editing. Resume from PROGRESS.md and docs/TEST_REPORT.md; check docs/DECISIONS.md and docs/KNOWN_ISSUES.md before changing anything they cover. Phases 0–8 have passed their gates (real-device checks pending: docs/REAL_DEVICE_CHECKLIST.md). The .NET backend lives in `services/` (see services/README.md).

## Architecture and standards

Next.js App Router (apps/web) with strict TypeScript, CesiumJS used directly (one Viewer, disposed on unmount, requestRenderMode), Zustand and TanStack Query. The shared Zod contract lives in packages/contracts and geo helpers in packages/geo-utils. Fetch providers server-side only, through the allowlisted fetcher with timeouts, bounded retries with jitter, a last-good cache and stale flags. Validate every external payload. Keep secrets out of git and out of `NEXT_PUBLIC_*` (`scripts/validate/secrets-scan.mjs`). Pages ship a strict per-page CSP (D-044): browser code may only contact this origin and NASA GIBS, and must not need `eval`. Cache Components stays off (D-010). The Cloudflare Worker build must keep passing. Commit reviewed changes by phase.

## Data integrity

Never fabricate data, licences, predictions, alerts or test results. A check that failed or was not run is recorded as such. TERRA is informational, not an emergency warning system. Use GeoJSON WGS84 (longitude, then latitude) and UTC ISO 8601. Preserve provider units and nulls. Reject impossible coordinates rather than correcting them (D-012). Record source, terms, cadence and limits in docs/SOURCE_REGISTRY.md, and save dated fixtures in data/fixtures before using a new provider. Show explicit unavailable or stale states, never decorative stand-ins for scientific fields.

## Design and performance

Follow the guide §02 tokens and docs/reference mockups. Colour is never the only encoding. Support keyboard use, visible focus, reduced motion, WebGL-loss and no-WebGL fallbacks, and an accessible event list. Lazy-load Cesium. Targets: initial non-map JS ≤ 250 KB gzip (currently 150–193 KB per page), p75 LCP 2.5 s, INP 200 ms, CLS 0.1, 30 FPS mobile and 50 FPS desktop on named devices.

## Acceptance

Each gate requires clean install, `npm run typecheck`, lint, `npm test`, `npm run build`, the OpenNext Worker build, and `npm run e2e` at 1440/768/390, plus screenshots. Backend changes also need `dotnet build services/Terra.slnx -c Release` (warnings are errors), `dotnet test services/Terra.slnx` (needs Docker for PostGIS), and the contract parity test. Normaliser changes must regenerate the golden files (`UPDATE_GOLDEN=1`) and keep the .NET adapters matching them. Record the actual commands and results in docs/TEST_REPORT.md, and unresolved gates in docs/KNOWN_ISSUES.md. Ask before new hosts, paid services, credentials or destructive operations. Release to terra.edrian.dev is Phase 9 unless the owner approves an earlier preview.

## Agent orchestration and usage

- Work in a single agent by default. Delegate only independent work with a clear parallel benefit.
- Use at most two concurrent sub-agents in normal development and three for comprehensive final audits. Keep responsibilities disjoint. Nested delegation requires explicit approval.
- Handle routine implementation, styling, documentation and minor fixes directly.
- Use Medium reasoning for routine tasks, High for complex implementation, and Extra High only for difficult architecture, GIS, scientific-data or WebGL work.
- Reuse project docs, fixtures and prior findings. Avoid re-running provider smoke tests or rescanning files already summarised in the docs.
- Verify minor changes with targeted tests (`npx vitest run <file>`, `npx playwright test -g <name> --project=desktop-1440`). Run the full suite only at phase completion.
- Exclude generated directories from scans and lint: public/cesium, .next, .open-next, node_modules, services/**/bin, services/**/obj.
- Keep token use focused on implementation quality and verification.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` before writing any code. Heed deprecation notices.

<!-- END:nextjs-agent-rules -->
