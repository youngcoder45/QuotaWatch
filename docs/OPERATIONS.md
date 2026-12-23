# Operations guide

## Install and run

```bash
cd quotawatch
cp .env.example .env
openssl rand -hex 32          # paste the value into QUOTAWATCH_MASTER_KEY
npm install
npm run build
npm start                     # http://127.0.0.1:4100
```

Dev mode: `npm run dev` starts the API on `127.0.0.1:4100` and Vite on `:5173`.

If an old dev process leaves the API down, the UI shows proxy errors (`ECONNREFUSED 127.0.0.1:4100`). Stop the process and run `npm run dev` again. Check with `curl http://127.0.0.1:4100/api/health`.

## First run

1. Open `http://127.0.0.1:4100`.
2. With `QUOTAWATCH_DEV_BYPASS=true`, loopback access is signed in as `local-dev`.
3. Go to **Settings → Owner Password** and create an owner account.
4. For a server that is not local only, remove `QUOTAWATCH_DEV_BYPASS` and log in with the owner password.
5. Add providers on **Providers → Add Provider**.

## Demo data

- Add: `npm run seed:demo` (or **Settings → Seed DEMO data**).
- Remove: `npm run seed:clear-demo` (or **Settings → Clear DEMO data**).
- `npm run seed` writes only defaults (settings and global alert rules).
- Demo accounts have `demo = 1`. The poller skips them. The UI shows a `DEMO` badge.

## Docker

```bash
cp .env.example .env
# set QUOTAWATCH_MASTER_KEY
docker compose up -d --build
docker compose logs -f quotawatch
curl http://127.0.0.1:4100/api/health
```

- Port mapping `127.0.0.1:4100:4100` keeps the service on localhost.
- The database file is `/data/quotawatch.db` in the `quotawatch-data` volume.
- Compose sets `QUOTAWATCH_DEV_BYPASS=false` and `HOST=0.0.0.0`.
- The image has not been built or tested in this environment. Check it before you depend on it.

## Environment variables

| Variable | Default | Notes |
| --- | --- | --- |
| `QUOTAWATCH_MASTER_KEY` | dev key file | 64 hex chars. Required for production. Losing it makes stored secrets unreadable. |
| `HOST` / `PORT` | `127.0.0.1` / `4100` | `QUOTAWATCH_HOST` / `QUOTAWATCH_PORT` also work. |
| `QUOTAWATCH_DB_PATH` | `./data/quotawatch.db` | SQLite file. |
| `QUOTAWATCH_DATA_DIR` | `./data` | Holds `.master_key` when the master key is unset. |
| `QUOTAWATCH_DEV_BYPASS` | unset | `true` signs in loopback clients only. |
| `QUOTAWATCH_COOKIE_SECURE` | unset | `true` sets the `Secure` flag on the session cookie. Use behind HTTPS. |
| `QUOTAWATCH_WEB_DIST` | auto | Built web folder. |
| `SEED_DEMO` | unset | `true` makes `npm run seed` seed demo data. |
| `QUOTAWATCH_URL`, `QUOTAWATCH_ANTIGRAVITY_*` | unset | Antigravity connector script options. |

Optional admin keys (`OPENAI_ADMIN_KEY`, `KIMI_ADMIN_KEY`, `OPENROUTER_MANAGEMENT_KEY`) are read from `.env` if present. Each adapter also takes a read-only key in the UI.

Proxy clients, including localhost, require an account proxy token or
QUOTAWATCH_PROXY_TOKEN. The development-only QUOTAWATCH_ALLOW_LOCAL_PROXY opt-in is
off by default. SDK/CLI collectors instead use revocable account-scoped collector tokens.
See [UNIFIED_TRACKING.md](UNIFIED_TRACKING.md).

## Backup and restore

Back up these two items together:

1. The SQLite database: stop the server or copy `quotawatch.db`, `quotawatch.db-wal` and `quotawatch.db-shm` together.
2. `QUOTAWATCH_MASTER_KEY` (or the dev `data/.master_key`).

You can also use **Settings → Export / Import Config**:

- **Redacted export:** secrets are masked. Use it to share configuration or keep a readable copy.
- **Encrypted export:** needs the owner password. The file contains a `v1.` AES-256-GCM envelope. To import it on another host, that host needs the same `QUOTAWATCH_MASTER_KEY`.
- **Import replaces data:** accounts, buckets, alert rules, logs, snapshots and alert events are deleted and rebuilt. Import also clears old logs. Read the [audit](AUDIT.md) finding about scoped alert rules before you import.

## Upgrades

1. Read `CHANGELOG.md`.
2. Stop the server.
3. Back up the database and master key.
4. Run `npm install`, `npm run build`.
5. Start the server. `migrate()` runs on startup.

## Troubleshooting

| Symptom | Cause and fix |
| --- | --- |
| `ECONNREFUSED 127.0.0.1:4100` in Vite log | API is not running. Start `npm run dev` again or `npm start`. Check `/api/health`. |
| `[vault] QUOTAWATCH_MASTER_KEY is not set` | Set the env var. In dev, a key file was created at `data/.master_key`. |
| `QUOTAWATCH_MASTER_KEY must be 64 hex characters` | Run `openssl rand -hex 32` and use the full value. |
| Proxy returns 404 | The `<slug>` is wrong. Copy the base from the Provider Detail page. |
| Poll errors after a key change | Use **Test Connection** on Provider Detail. Check `poller.lastError`. Stored key may be for the wrong region or key type. |
| Z.ai quota poller fails | It is best-effort and unofficial. Confirm the Coding Plan key and base URL. The dashboard keeps working. |
| Cloudflare bucket shows `GRAPHQL_EMPTY_OR_DELAYED` | GraphQL returned an empty array. Provider and local estimates are kept separate; the local estimate is a low-confidence fallback only when provider data is unavailable. |
| Port 4100 in use | Find the process: `ss -ltnp \| grep 4100`. Stop it or set `PORT` in `.env`. |
| Login locked | 10 failed logins in 5 minutes block the IP for the rest of the window. Restarting the server clears the in-memory counter. |

## Security checklist for a public host

- Set a strong `QUOTAWATCH_MASTER_KEY`.
- Remove `QUOTAWATCH_DEV_BYPASS` or set it to `false`.
- Create an owner password.
- Put the server behind HTTPS and set `QUOTAWATCH_COOKIE_SECURE=true`.
- Do not publish the proxy to the internet. It uses separate inference credentials rather than owner sessions. See [AUDIT.md](AUDIT.md).
- Keep the default `HOST=127.0.0.1` unless you use a reverse proxy in front.
