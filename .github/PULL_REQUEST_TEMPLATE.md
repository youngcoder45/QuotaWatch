## What changed

Describe the change and why it is needed. Link the issue if one exists.

- Closes / fixes: #

## How I checked it

- [ ] `npm run typecheck`
- [ ] Focused test (`npm test`, or a named test file)
- [ ] `npm run build` if the build output or imports changed
- [ ] `npm run check:secrets` if I added strings that look like keys
- [ ] I viewed UI changes in a browser, or I did not touch the UI

## Safety checklist

- [ ] No API key, admin key, session cookie, password, webhook secret or `QUOTAWATCH_MASTER_KEY` in code, logs, screenshots or tests.
- [ ] New or changed data sources show the correct telemetry source badge.
- [ ] No fake live data.
- [ ] Docs updated (`README.md`, `docs/PROVIDERS.md`, `docs/TESTING.md` or others) and `CHANGELOG.md` has an entry for user-visible changes.

## Notes for the reviewer

Screenshots, migration notes, follow-up work, or open questions.
