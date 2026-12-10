# pgPulse

[![CI](https://github.com/Omkar-Gadagi/pgpulse/actions/workflows/ci.yml/badge.svg)](https://github.com/Omkar-Gadagi/pgpulse/actions/workflows/ci.yml)

**Live PostgreSQL health and performance monitor.** Connections, transactions per second, cache hit ratio, slow queries, locks, table bloat, unused indexes and alerts, updating in real time behind a login with admin and viewer roles.

**Built with** React, TypeScript, Node.js, Express, Socket.IO, PostgreSQL 16, Highcharts, Tailwind CSS, Docker and GitHub Actions.

![pgPulse dashboard](docs/screenshots/dashboard.png)

## Why

When an app slows down, the cause is very often the database: one expensive query, a missing index, a transaction left open. PostgreSQL already records all of this in its built-in statistics views, but reading them takes special SQL and arithmetic on raw counters. pgPulse connects with a **read-only** monitoring role, reads those views, and turns them into live dashboards, diagnostics and alerts.

## Features

- **Live dashboard.** KPI cards and charts update every 2 seconds over WebSockets, with a 15 min / 1 h / 6 h / 24 h range picker.
- **Slow queries.** Search and sort every statement Postgres has recorded. Each one shows its share of total execution time and opens a detail drawer with the formatted SQL.
- **Activity & Locks.** Live sessions and a blocking tree showing who holds a lock and who is waiting behind it.
- **Tables & Indexes.** Disk usage treemap and automatic findings: missing indexes, unused indexes, dead-row build-up, tables never analyzed.
- **Alerts.** Threshold rules checked on the server every 10 seconds, even when nobody is watching, with history and live notifications.
- **Command palette and CSV export.** Press Ctrl+K to jump to any page, table or query; download queries, tables and indexes as CSV.
- **Login and roles.** Admins manage users and alert rules; viewers can see everything but change nothing.
- **Safe by design.** pgPulse never writes to the database it monitors.

<table>
  <tr>
    <td><img src="docs/screenshots/queries.png" alt="Slow queries page"></td>
    <td><img src="docs/screenshots/query-drawer.png" alt="Query detail drawer"></td>
  </tr>
  <tr>
    <td><img src="docs/screenshots/activity.png" alt="Activity and locks page with a blocking tree"></td>
    <td><img src="docs/screenshots/tables.png" alt="Tables and indexes page with findings and a disk-space treemap"></td>
  </tr>
</table>

![Alerts page](docs/screenshots/alerts.png)

## Quick start

Requires [Docker Desktop](https://www.docker.com/products/docker-desktop/).

```bash
git clone https://github.com/Omkar-Gadagi/pgpulse.git
cd pgpulse
cp .env.example .env          # Windows PowerShell: Copy-Item .env.example .env
docker compose up --build
```

Open **http://localhost:5173** and sign in with `admin@pgpulse.local` / `change-me-admin-password` (set in `.env`; change it for anything beyond a local demo).

The demo starts PostgreSQL with generated traffic, deliberately slow queries, a recurring lock conflict and an unused index, so every page has real data to show.

### Local development

```bash
npm install
docker compose up -d postgres loadgen   # database on localhost:5433
npm run dev:server                      # API on http://localhost:4000
npm run dev:web                         # UI on http://localhost:5173
```

### Why is this query slow? (optional)

pgPulse shows *which* queries are slow. Its companion [PlanWise](https://github.com/Omkar-Gadagi/PlanWise) explains *why* and suggests a fix. Set `PLANWISE_URL` (and `PLANWISE_API_KEY`) in `.env` and the query drawer gets an **Analyze with PlanWise** button. The query is only planned, never run again. Setup for running both: [PlanWise docs/PGPULSE.md](https://github.com/Omkar-Gadagi/PlanWise/blob/main/docs/PGPULSE.md).

### Tests

```bash
npm test                    # server unit tests + web component tests
npm run test:integration    # API tests against the real database
```

The server has 96 tests and the web app 63. GitHub Actions runs all of them on every push, against a real PostgreSQL 16, and builds both Docker images.

## Architecture

```
 Browser (React + TypeScript)
   │  REST /api/*  with a session cookie
   │  Socket.IO    live metrics and alerts
   ▼
 Node.js server (Express + Socket.IO)
   ├─ live collector (only while the dashboard is open) · history sampler · alert engine
   ├─ read-only pool ──► monitored PostgreSQL   statistics views, locks
   └─ app pool ────────► pgPulse's own database   history, users, sessions, alerts
```

- **Two databases, on purpose.** The monitored database is only ever read. Everything pgPulse needs to write goes to its own database, so it never adds tables or load to the system it watches.
- **Read-only, three ways.** pgPulse connects with a role that has only the built-in `pg_monitor` privilege, which can read statistics but no table data. Every session is read-only, statements time out after 5 seconds, and there are at most 5 connections.
- **Rates from counters.** Postgres exposes running totals, so transactions per second and cache hit ratio come from the difference between two readings, including handling for statistics resets.

## Security

- Passwords hashed with scrypt at OWASP's settings; anyone still using the example password is told to change it.
- Server-side sessions in an httpOnly, SameSite cookie; ending one also closes its live connection.
- Role checks on every write, plus login rate limiting per account and per IP address.
- CSRF protection (an Origin check on writes and on the WebSocket).
- Input validation on every request, and SQL that only uses bind parameters and whitelists.
- A strict Content-Security-Policy and other security headers.
- The server uses its own database user that owns only pgPulse's database, never the superuser.
- Docker publishes ports on 127.0.0.1 only, and containers run as non-root users.

See [SECURITY.md](SECURITY.md) for production hardening and how to report a vulnerability.

## License

[MIT](LICENSE) © 2026 Gadagi Omkar

Charts use [Highcharts](https://www.highcharts.com/), which is free for non-commercial use; commercial use requires a Highcharts licence.
