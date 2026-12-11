# TERRA — Earth Intelligence

*One planet. Millions of signals.*

An interactive planetary monitor: live USGS earthquakes and NASA EONET natural events on a CesiumJS globe, with every point's measurement, units, source and UTC timestamp visible.

> Informational environmental visualization, not an official emergency warning system.

![Global monitor](docs/screenshots/phase-1-2/desktop-1440-selected.png)

## Run
```bash
npm ci
npm run dev          # http://localhost:3000
npm test             # unit + contract tests on dated fixtures
npm run e2e          # Playwright: 1440 / 768 / 390
npm run smoke        # provider smoke test → data/sources/
```
Behind an HTTP proxy, server-side fetch needs `NODE_USE_ENV_PROXY=1` (Node ≥ 22.21).

## Deploy (Cloudflare Workers)
```bash
cd apps/web && npm run deploy    # opennextjs-cloudflare build && deploy
```

## Docs
[Build guide](docs/BUILD_GUIDE.md) · [Plan](docs/IMPLEMENTATION_PLAN.md) · [Progress](PROGRESS.md) · [Decisions](docs/DECISIONS.md) · [Sources](docs/SOURCE_REGISTRY.md) · [Data verification](docs/DATA_VERIFICATION.md) · [Tests](docs/TEST_REPORT.md) · [Known issues](docs/KNOWN_ISSUES.md) · [Agents](AGENTS.md)

## Data
USGS Earthquake Hazards Program (public domain) · NASA EONET · NASA GIBS / EOSDIS · CesiumJS (Apache-2.0)

Built by [Edrian Nathaniel Sangco](https://edrian.dev).
