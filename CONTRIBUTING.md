# Contributing to QuotaWatch

Thanks for helping. Small, focused changes with tests and clear commit messages are the easiest to review.

## Development setup

Requirements: Node.js 22+ and npm.

```bash
cp .env.example .env
# Generate the master key and paste it into QUOTAWATCH_MASTER_KEY:
openssl rand -hex 32
npm install
npm run dev          # server :4100, Vite :5173
```

Optional demo data (clearly badged, never polled):

```bash
npm run seed:demo
npm run seed:clear-demo
```

## Checks before you commit or open a pull request

```bash
npm run typecheck
npm test
npm run build
npm run check:secrets
```

Run the smallest check for your change. If you change polls or parsers, add a saved-response test in `apps/server/test/` with a fixture under `apps/server/test/fixtures/`. Do not call live provider APIs in tests.

## Agent rules and the code graph

Agents must read [AGENTS.md](AGENTS.md). It holds the Graphify commands and the mandatory commit and stage rule. Run `graphify update .` after code edits. Do not commit `graphify-out/cache/` or `graphify-out/20*/`.

## What to work on

- [docs/ROADMAP.md](docs/ROADMAP.md) has phases and candidates.
- [docs/AUDIT.md](docs/AUDIT.md) has known defects with severity.
- [docs/ALL_IN_ONE_PLAN.md](docs/ALL_IN_ONE_PLAN.md) has the direct-first dashboard plan.
- [docs/PROVIDERS.md](docs/PROVIDERS.md) lists what each provider adapter can read without the proxy.

## Design rules

From [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md):

- No fake live data. Demo records are tagged and badged.
- No secret goes to the browser or into logs.
- A preset, price or neuron rate is editable.
- Each bucket shows its telemetry source: `LIVE_API`, `LIVE_HEADER`, `PROXY_METER`, `LOCAL_DAEMON` or `MANUAL`.
- The proxy is optional. The UI must not say the proxy is required.

## Commits and pull requests

- Commit and stage after a significant change (about 100–200 changed lines, a finished fix or feature, or the end of a session).
- Do not commit `.env`, `data/`, databases or any real key.
- Use the pull request template. Complete the safety checklist.
- Add a `CHANGELOG.md` entry under `[Unreleased]` for user-visible changes.
- Use the issue forms for bug reports, feature requests, documentation issues and provider adapter drift.
