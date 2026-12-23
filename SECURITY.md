# Security policy

QuotaWatch stores API keys, admin keys, SMTP passwords and webhook secrets. Treat a report about secret handling, authentication or the proxy as high priority.

## Supported versions

| Version | Supported |
| --- | --- |
| 1.0.x | Yes |

## Report a vulnerability

Do not open a public issue. Use GitHub private vulnerability reporting:

https://github.com/youngcoder45/QuotaWatch/security/advisories/new

Include the affected route or file, steps to reproduce and the impact. Redact all real keys, cookies and account IDs. Do not test against hosts or accounts you do not own.

## Secrets in this repository

- Never commit `.env`, `data/`, `*.db`, `*.db-wal`, `*.db-shm`, master keys, exported config files or screenshots with keys. They are in `.gitignore`.
- Committed demo keys in `apps/server/src/db/demo.ts` are fake placeholders and are marked `DEMO`.
- `npm run check:secrets` scans tracked files for common provider key patterns, tokens and private key blocks. CI runs it on every push and pull request.
- If a real key reaches a commit: revoke and rotate the key at the provider first, then clean the history. A deleted commit is still readable.

## How QuotaWatch protects secrets

- Stored provider keys, admin keys, SMTP passwords and webhook secrets are encrypted with AES-256-GCM. The master key comes from `QUOTAWATCH_MASTER_KEY` (64 hex chars). In development only, it can fall back to `data/.master_key` (mode `0600`).
- The API sends masked suffixes to the browser. It never sends full secrets.
- Authorization headers and raw provider keys are not written to request logs.
- Config export is redacted by default. The encrypted export needs the owner password and the same master key on the target instance.

## Known open security items

The 1.0.0 audit lists open findings with severity and fixes in [docs/AUDIT.md](docs/AUDIT.md). Two are High:

- The proxy `/proxy/*` has no session check. This is safe only because the server binds to `127.0.0.1` by default. Do not expose the proxy to the internet until this is fixed.
- Config import drops alert rule scope.

Before you expose QuotaWatch beyond localhost, read the hardening checklist in [docs/OPERATIONS.md](docs/OPERATIONS.md#security-checklist-for-a-public-host).

## If a secret is exposed

1. Revoke the key, token or webhook secret at the provider.
2. Change the owner password and sign out sessions.
3. If `QUOTAWATCH_MASTER_KEY` leaked, generate a new 64 hex char key and re-enter stored provider keys. Old encrypted values become unreadable.
4. Check request logs, exports and backups for copies.


## Proxy and collector boundaries

Proxy inference requires a per-account access token, or the server proxy token if
no account token is configured. Loopback is not exempt unless explicitly opted in
with QUOTAWATCH_ALLOW_LOCAL_PROXY. Browser proxy requests and default administrative
paths are rejected. QuotaWatch control headers are stripped before forwarding.

Collector credentials are separate, account-bound, hashed at rest, expiring and
revocable. They accept usage evidence but cannot read the dashboard or invoke
inference. Collectors are trusted telemetry writers: fabricated usage from a
compromised collector cannot be distinguished from truthful instrumentation.
Provider reports and local estimates retain separate provenance.

See [UNIFIED_TRACKING.md](docs/UNIFIED_TRACKING.md) for setup and coverage limits.
