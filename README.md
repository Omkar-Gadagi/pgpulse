# pgPulse

[![CI](https://github.com/Omkar-Gadagi/pgpulse/actions/workflows/ci.yml/badge.svg)](https://github.com/Omkar-Gadagi/pgpulse/actions/workflows/ci.yml)

**Live PostgreSQL health and performance monitor.** Connections, transactions per second, cache hit ratio, slow queries, locks, table bloat, unused indexes, and alerts, updating in real time behind a login with admin and viewer roles.

![pgPulse dashboard](docs/screenshots/dashboard.png)

## What it is and why

When an app slows down, the cause is very often the database: one expensive query, a missing index, a transaction left open. Postgres already records all of this in its built-in statistics views (`pg_stat_activity`, `pg_stat_database`, `pg_stat_statements`, `pg_stat_user_tables`, `pg_locks`), but reading them means knowing the right SQL and doing arithmetic on raw counters. pgPulse connects with a **read-only** monitoring role, reads those views, and turns them into live dashboards, diagnostics and alerts.

## Features

- **Live dashboard over WebSockets.** Five KPI cards (active connections, TPS, cache hit %, database size, longest running query) that update every 2 seconds and turn amber or red at thresholds.
- **Live Highcharts with a range picker.** Transactions/sec and "connections by state" for the last 15 min, 1 h, 6 h or 24 h. They are pre-filled from stored history, then live points are appended with `series.addPoint` (thinned on wide ranges) instead of re-rendering the chart.
- **Slow queries.** Search (debounced), sort by total time, mean time or calls, % share of total execution time, a donut of the top 10, and a detail drawer with formatted SQL, a copy button and per-query cache hit ratio.
- **Activity & Locks.** Every session from `pg_stat_activity` and a **blocking tree** built from `pg_blocking_pids()`: who holds the lock, who is queued behind it, and the exact lock each one waits for (from `pg_locks`).
- **Tables & Indexes.** Table and index sizes, live vs dead rows, sequential vs index scans, last vacuum/analyze, and a **treemap** of disk space. **Findings** are worked out on the server: full-scan-heavy tables (missing index?), unused indexes, dead-row build-up, and tables never analyzed.
- **Alerts.** Threshold rules on 10 metrics (cache hit, longest query, blocked sessions, database unreachable, …). They are evaluated on the server every 10 seconds whether or not anyone has pgPulse open, with "must hold for N seconds" durations, firing/resolved history, live toasts and a bell with the firing count.
- **Login, roles and users.** Email + password login with server-side sessions. **Admins** manage users and alert rules; **viewers** can see everything but change nothing. Change your own password in Settings.
- **Safe by design.** Never writes to the monitored database: a dedicated `pg_monitor` role, read-only sessions, a 5-second statement timeout and at most 5 connections. See [Security](#security).
- **Resilient and accessible.** Clear banners when the server or database is down, automatic reconnects, keyboard-navigable tables and drawers, visible focus, status never shown by colour alone, and `prefers-reduced-motion` respected.
- **One-command demo, tested, with CI.** `docker compose up` starts Postgres with generated traffic, slow queries, a staged lock conflict and an unused index. There are 92 automated tests, and GitHub Actions runs them against a real PostgreSQL 16.

<table>
  <tr>
    <td><img src="docs/screenshots/queries.png" alt="Slow queries page with search, sort and a donut of the top 10 statements"></td>
    <td><img src="docs/screenshots/query-drawer.png" alt="Query detail drawer with formatted SQL and statistics"></td>
  </tr>
</table>

![Activity & Locks: an idle-in-transaction session blocking two writers](docs/screenshots/activity.png)

*Activity & Locks catching the classic incident: a client opened a transaction, updated a row and went quiet ("idle in transaction"), so two other writers queue behind its row lock.*

![Tables & Indexes: findings, disk-space treemap and table statistics](docs/screenshots/tables.png)

*Tables & Indexes flagging a 500k-row table with no index that has been fully scanned thousands of times, an index nothing ever reads, and a table that is 12% dead rows.*

![Alerts: firing alerts, rules and history](docs/screenshots/alerts.png)

## Quick start (Docker)

Requires [Docker Desktop](https://www.docker.com/products/docker-desktop/) (or Docker Engine with Compose v2).

```bash
git clone https://github.com/Omkar-Gadagi/pgpulse.git
cd pgpulse
cp .env.example .env          # Windows PowerShell: Copy-Item .env.example .env
docker compose up --build
```

Open **http://localhost:5173** and sign in with the admin account from `.env`: by default `admin@pgpulse.local` / `change-me-admin-password`. **Change it** (Settings → Your account) for anything beyond a local demo. The dashboard goes live within a few seconds.

| Service | What it is | Host port |
|---|---|---|
| `postgres` | PostgreSQL 16 with `pg_stat_statements`: `demo_shop` (monitored) and `pgpulse` (app) | `5433` |
| `loadgen` | `pgbench` traffic, slow queries on a 500k-row table with no index, a staged lock conflict every 30–60 s, and one deliberately unused index | n/a |
| `server` | pgPulse API (Express + Socket.IO) | `4000` |
| `web` | pgPulse UI (static build served by nginx with security headers) | `5173` |

Ports are configurable in `.env` (`POSTGRES_PORT`, `SERVER_PORT`, `WEB_PORT`). Stop with `docker compose down`; add `-v` to also delete the demo data.

## Local development

Run the database in Docker and the app on your machine, with hot reload:

```bash
npm install
docker compose up -d postgres loadgen   # Postgres on localhost:5433
npm run dev:server                      # API on http://localhost:4000 (node --watch)
npm run dev:web                         # UI on http://localhost:5173 (Vite)
```

`npm run watch:metrics` signs in with the admin from `.env` and prints the live Socket.IO feed, including alerts, in the terminal.

> Docker's `server`/`web` containers and the local dev servers use the same ports (4000, 5173). Run one or the other.

## Testing

| Suite | Command | What it covers |
|---|---|---|
| Server unit | `npm test -w @pgpulse/server` | TPS/cache-hit delta maths, password hashing, the alert state machine, table findings, SQL whitelist and LIKE escaping |
| Server integration | `npm run test:integration -w @pgpulse/server` | The real Express app against real Postgres: login, sessions, logout, rate limiting, password change, roles, CSRF, validation, every endpoint |
| Web | `npm test -w @pgpulse/web` | Formatters, thresholds, alert units, blocking tree, open-redirect guard, and components (keyboard sorting, aria-sort, findings, login flow) with React Testing Library |

Integration tests need the databases: start them with `docker compose up -d postgres`, then run the command. They create uniquely named users and rules and delete them afterwards. Server tests use Node's built-in test runner and need **Node 22+**; production runs on Node 20.

**CI** ([`.github/workflows/ci.yml`](.github/workflows/ci.yml)) runs on every push and pull request:
- web: type-check, lint, tests, build;
- server: unit and integration tests against PostgreSQL 16 started with `pg_stat_statements` and the demo's init scripts;
- `npm audit` (fails on high severity);
- both Docker images built.

## Architecture

```
 Browser ─ React + TypeScript (Vite, React Router, Tailwind, shadcn/ui, Highcharts)
   │  REST       /api/*   with the session cookie (httpOnly, SameSite=Lax)
   │  Socket.IO  handshake authenticated by the same cookie
   │             "dashboard" room: metrics:update 2s, queries:top 10s · alert:event to everyone
   ▼
 Node.js server ─ Express + Socket.IO
   helmet → CORS allowlist → 10 kB body limit → rate limit → session → Origin check (CSRF)
   → requireAuth / requireRole → zod validation → route
   │
   ├─ overview collector ── only while someone watches the dashboard
   ├─ history sampler ───── every 60s, independent of viewers
   ├─ alert engine ──────── every 10s, independent of viewers; pure state machine + DB events
   │
   ├─ targetPool (max 5, read-only, statement_timeout 5s)
   │     └──► monitored Postgres  "demo_shop"   pg_stat_* views, pg_locks (read only)
   └─ appPool
         └──► pgPulse's own Postgres "pgpulse"  metric_samples · users · sessions
                                                alert_rules · alert_events
```

**Two databases, on purpose.** The monitored database is only ever read. pgPulse's own data (history, users, sessions, alerts) lives in a separate database, so the tool never adds tables or writes load to the system it watches. In the demo both live in one Postgres container; in real use point `TARGET_DATABASE_URL` at any Postgres.

**Read-only, three ways.** The server connects to the target as `pgpulse_reader`:
1. The role is granted the built-in **`pg_monitor`** role, which can read every statistics view but no table data.
2. Every session runs with `default_transaction_read_only = on`, set on the role *and* by the pool.
3. Every statement is cancelled after 5 seconds, and the pool holds at most 5 connections.

**Socket.IO for live data, REST for everything else.** The dashboard joins a Socket.IO room. The server runs its collector only while that room has members, so an idle pgPulse puts no load on the database. On-demand data (queries, activity, tables, history, alerts, users) is REST. Alert events are pushed to every connected (that is, logged-in) client.

## Security

**Authentication**
- **Password storage:** hashed with Node's built-in **scrypt** (memory-hard, random salt, parameters stored with the hash). Comparison is constant-time, and login does the same scrypt work for unknown emails, so timing doesn't reveal which accounts exist. Passwords need at least 12 characters.
- **Sessions:** a 256-bit random token in an **httpOnly, SameSite=Lax** cookie (`Secure` when `COOKIE_SECURE=true`). Only its SHA-256 is stored, so a leaked sessions table can't be replayed. Sessions are server-side, so logout, user removal and password changes take effect immediately. Changing your password signs out your other sessions.
- **Brute force:** at most 10 failed logins per IP + email per 15 minutes (`LOGIN_RATE_LIMIT`), plus a global API rate limit.
- **WebSocket:** the handshake must carry a valid session and come from an allowed Origin.

**Authorization**
- Every route except `/api/health` and login requires a session.
- User management and alert-rule changes require `admin`, checked on the server (the UI only hides the controls).
- You can't delete yourself, or delete or demote the last admin.

**Web hardening**
- **CSRF:** SameSite cookies, plus every write must come from an allowlisted `Origin`.
- **API headers (helmet):** `default-src 'none'` CSP, `nosniff`, `frame-ancestors 'none'`, `Referrer-Policy`, and HSTS when served over HTTPS.
- **UI headers (nginx):** a strict CSP (scripts only from itself, `connect-src` only to the API), `X-Frame-Options: DENY`, `nosniff`, `Permissions-Policy`, and no server version.
- **Input:** every request body and parameter is validated with **zod**, JSON bodies are capped at 10 kB, and SQL uses bind parameters plus whitelists (no string-built SQL from user input).
- **Redirects:** the login page only follows same-site `?next=` paths (open-redirect guard).
- **Information exposure:** anonymous health checks don't reveal the database name or version, and API responses never include password hashes or connection URLs.

**Infrastructure**
- Containers run as non-root users (`node`, `nginx`).
- Secrets live in `.env` (git-ignored) and are kept out of images by `.dockerignore`.
- `npm audit` runs in CI.

See [SECURITY.md](SECURITY.md) for production hardening and how to report a vulnerability.

## How the metrics are calculated

`pg_stat_database` exposes **cumulative counters** since the last stats reset, so pgPulse takes two readings and uses the difference:

```
TPS             = Δ(xact_commit + xact_rollback) / Δseconds
cache hit ratio = Δblks_hit / (Δblks_hit + Δblks_read)
```

Edge cases ([`collectors/overview.js`](apps/server/src/collectors/overview.js), unit-tested):
- **No baseline, or one older than 30 s:** take a reading, wait 1 s, then measure.
- **Negative deltas:** the stats were reset, so the value is `null`.
- **Windows under 250 ms:** ignored as too noisy.
- **Concurrent readers:** they share one database read.

The cache-hit KPI shows a **30-second average** because a single 2-second window swings too much to read.

| Threshold | Amber | Red |
|---|---|---|
| Cache hit ratio | < 99% | < 95% |
| Longest running query | > 5 s | > 30 s |
| Longest open transaction | > 1 min | > 5 min |

**Alerts** are a state machine per rule ([`alerts/evaluator.js`](apps/server/src/alerts/evaluator.js)):
- A breach starts a timer, and holding for `duration` opens a `firing` event (at most one per rule, enforced by a partial unique index). The peak value is tracked.
- Clearing marks the event `resolved`. Missing data changes nothing, and disabling a rule resolves its open event.
- Open events are re-read from the database every cycle, so restarts neither lose nor duplicate them.

## API reference

### REST

All endpoints except health and login need the session cookie; writes need an allowed `Origin`.

| Method | Endpoint | Access | Returns |
|---|---|---|---|
| `GET` | `/api/health` | public | `{ ok, targetReachable }`, plus `postgresVersion`, `database` when logged in |
| `POST` | `/api/auth/login` | public | `{ user }` and sets the session cookie; 401 / 429 |
| `POST` | `/api/auth/logout` | any | 204, session revoked |
| `GET` | `/api/auth/me` | user | `{ user }` |
| `POST` | `/api/auth/password` | user | 204; `{ currentPassword, newPassword }` |
| `GET` `POST` | `/api/users` | admin | list / create `{ email, password, role }` |
| `PATCH` `DELETE` | `/api/users/:id` | admin | change role / remove (guard rails → 409) |
| `GET` | `/api/overview` | user | current snapshot (same shape as `metrics:update`) |
| `GET` | `/api/queries?sort=total_time&limit=50&search=` | user | `{ sort, limit, search, totalExecTimeMs, queries[] }`; `sort` whitelisted, `limit` 1–200 |
| `GET` | `/api/queries/:queryId` | user | one statement's SQL and stats; 404 if unknown |
| `GET` | `/api/metrics/history?range=1h` | user | `{ range, samples[] }`; `range` ∈ `1h`, `6h`, `24h` |
| `GET` | `/api/activity` | user | `{ ts, summary, sessions[] }` with `blockedBy[]`, `blocking[]`, `waitingFor` |
| `GET` | `/api/tables` | user | `{ ts, statsReset, summary, findings[], tables[], indexes[] }` |
| `GET` | `/api/alerts/metrics` | user | metrics a rule can watch |
| `GET` `POST` | `/api/alerts/rules` | user / **admin** | list / create `{ name, metric, operator, threshold, durationSeconds, severity, enabled }` |
| `PATCH` `DELETE` | `/api/alerts/rules/:id` | admin | update any field / delete |
| `GET` | `/api/alerts/events?status=firing&limit=100` | user | alert history, newest first |
| `GET` | `/api/settings` | user | instance configuration (no secrets) |

Errors are JSON:
- `400` for invalid input, with per-field `fields[]`;
- `401` when you're not logged in;
- `403` for the wrong role or a foreign Origin;
- `409` when a guard rail blocks the change;
- `413` when the body is too large;
- `503` when a database is unreachable, with the reason.

### Socket.IO

The handshake requires a valid session cookie; otherwise the connection is refused with `unauthorized`.

| Direction | Event | Payload |
|---|---|---|
| client → server | `dashboard:subscribe` / `dashboard:unsubscribe` | none |
| server → client | `metrics:update` (every 2 s) | `{ ts, connections: { active, idle, idleInTransaction, total }, tps, cacheHitRatio, dbSizeBytes, longestQuerySeconds }` |
| server → client | `queries:top` (every 10 s) | `{ ts, queries[] }`: top 5 by total time |
| server → client | `target:status` (on change) | `{ reachable, error? }` |
| server → client | `alert:event` | a firing or resolved alert event |

## Configuration

Everything is set in `.env` (see [`.env.example`](.env.example), which documents every variable):
- **Database URLs:** `TARGET_DATABASE_URL`, `APP_DATABASE_URL`.
- **Ports:** `SERVER_PORT`, `WEB_PORT`, `POSTGRES_PORT`.
- **Intervals:** `COLLECT_INTERVAL_MS`, `SAMPLE_INTERVAL_MS`, `ALERT_INTERVAL_MS`.
- **The first admin:** `ADMIN_EMAIL`, `ADMIN_PASSWORD`. This account is created only when there are no users yet.
- **Sessions and security:** `SESSION_TTL_HOURS`, `COOKIE_SECURE`, `LOGIN_RATE_LIMIT`, `CORS_ORIGIN`, `TRUST_PROXY`.

## Tech stack

| Layer | Tools |
|---|---|
| Frontend | React 19, TypeScript, Vite, React Router, Tailwind CSS v4, shadcn/ui (Radix), Motion, sonner, lucide icons |
| Charts | Highcharts (line, area, solid gauge, pie, treemap) + `highcharts-react-official` |
| Realtime | Socket.IO (server + client) |
| Backend | Node.js 20, Express 5 (JavaScript, ES modules), `pg`, zod, helmet, express-rate-limit |
| Database | PostgreSQL 16, `pg_stat_statements`, `pgbench` for demo load |
| Testing | Node test runner + supertest, Vitest + React Testing Library + jsdom |
| Tooling | npm workspaces monorepo, Docker Compose, nginx, GitHub Actions |

## Project structure

```
pgpulse/
├── .github/workflows/ci.yml     typecheck, lint, tests (real Postgres), audit, docker build
├── apps/
│   ├── server/                  Node.js API (JavaScript, ES modules)
│   │   ├── src/
│   │   │   ├── index.js         bootstrap: migrate, first admin, jobs, graceful shutdown
│   │   │   ├── app.js           Express app: security middleware + routes (used by tests)
│   │   │   ├── config.js        environment variables, validated
│   │   │   ├── socket.js        authenticated Socket.IO, dashboard room, alert broadcast
│   │   │   ├── lib/             auth (sessions, users), password (scrypt), middleware
│   │   │   ├── alerts/          metric registry, evaluator (state machine + engine)
│   │   │   ├── db/              target (read-only) and app pools, startup migration
│   │   │   ├── collectors/      overview (deltas), queries, activity, tables, sampler
│   │   │   ├── routes/          health, auth, users, overview, queries, metrics,
│   │   │   │                    activity, tables, alerts, settings
│   │   │   └── sql/             the statistics queries, as real .sql files
│   │   ├── test/                unit/ and integration/ (node:test + supertest)
│   │   ├── scripts/watch-metrics.js
│   │   └── Dockerfile
│   └── web/                     React + TypeScript UI
│       ├── src/
│       │   ├── app/             router, auth guard, auth/alerts/live-status providers
│       │   ├── pages/           Login, Dashboard, Queries, Activity, Tables, Alerts, Settings
│       │   ├── components/      layout/, dashboard/, queries/, activity/, tables/,
│       │   │                    alerts/, settings/, ui/ (shadcn)
│       │   ├── hooks/           useAuth, useSocket, useMetrics, useQueries, useActivity, …
│       │   ├── charts/          Highcharts setup, dark theme, live-window helper
│       │   └── lib/             api client, types, formatters, thresholds, alert units
│       ├── nginx/               nginx config + security headers (templates)
│       └── Dockerfile
├── docker/
│   ├── postgres/                init.sh + init.sql (databases, read-only role)
│   └── loadgen/run.sh           pgbench, slow queries, long sleeps, lock conflict, unused index
├── docs/screenshots/
├── docker-compose.yml
├── .env.example
└── SECURITY.md
```

## Roadmap

- [x] Live dashboard (KPIs, TPS, connections, top queries, cache gauge)
- [x] Slow queries page (search, sort, detail drawer, top-10 donut)
- [x] One-command Docker demo
- [x] Activity & Locks: live sessions and a blocking-lock tree
- [x] Tables & Indexes: sizes, dead rows, vacuum status, unused indexes (treemap)
- [x] History range picker (15 min / 1 h / 6 h / 24 h)
- [x] Alerts: threshold rules, durations, history, live notifications
- [x] Authentication, admin/viewer roles, user management, security hardening
- [x] Tests (server unit + integration, web components) and GitHub Actions CI
- [ ] Alert delivery to email / Slack / webhooks
- [ ] Monitor several databases (saved connections chosen in the UI)
- [ ] SSO (OIDC) and audit log of admin actions
- [ ] End-to-end browser tests (Playwright)
- [ ] Hosted live demo

## License

[MIT](LICENSE) © 2026 Gadagi Omkar

Charts use [Highcharts](https://www.highcharts.com/), which is **free for non-commercial use; commercial use requires a Highcharts licence.**
