# Security

## Reporting a vulnerability

Please **don't open a public issue** for security problems. Use GitHub's
[private vulnerability reporting](https://github.com/Omkar-Gadagi/pgpulse/security/advisories/new)
on this repository, with steps to reproduce and the impact you see. You'll get an
answer within a few days.

## What pgPulse protects

| Asset | How |
|---|---|
| The databases | The server's own database user owns only the `pgpulse` database: no superuser, no other databases, can't create roles. A setup step re-applies this (and the passwords from `.env`) on every `docker compose up`. Docker publishes every port on 127.0.0.1 only. |
| The monitored database | Connects as a `pg_monitor` role that can read statistics but no table data; read-only sessions (role setting **and** pool option); 5 s statement timeout; at most 5 connections. pgPulse never writes to it. |
| Accounts | scrypt password hashes (N=2^15, r=8, p=3, OWASP's baseline) with random salts, upgraded automatically at login when the settings rise; constant-time comparison; same work for unknown emails; minimum 12 characters; the example password from `.env.example` can't be chosen and triggers a warning until changed; rate limits on login (per IP + email, and per IP against password spraying) and on wrong current passwords when changing it. |
| Sessions | 256-bit random token in an httpOnly, SameSite=Lax cookie (Secure with `COOKIE_SECURE=true`); only its SHA-256 is stored; a new token on every login; revocable (logout, user removal, password change), which also disconnects that session's live WebSocket. |
| Admin actions | Server-side role checks (`admin` vs `viewer`) on every write; guard rails so the last admin can't be removed or demoted, even by simultaneous requests. |
| The browser | Strict CSP on UI and API, `X-Frame-Options: DENY` / `frame-ancestors 'none'`, `nosniff`, no inline scripts, same-site redirects only after login. |
| Requests | CSRF Origin check on every write and on the WebSocket handshake; zod validation; repeated query parameters rejected; 10 kB body limit (10 kB WebSocket messages); SQL via bind parameters and whitelists only. |

## Running pgPulse in production

The defaults are for a **local demo**. Before exposing pgPulse to a network:

1. **Change the admin credentials.** Set a strong `ADMIN_PASSWORD` before the first start, or change the password in Settings right after. Remove `ADMIN_PASSWORD` from the environment afterwards: it's only read when no users exist.
2. **Serve it over HTTPS.** Put a TLS-terminating reverse proxy (nginx, Caddy, a cloud load balancer) in front of both the UI and the API.
   - Set `COOKIE_SECURE=true`. This also turns on HSTS.
   - Set `TRUST_PROXY=1`, so rate limiting sees real client IPs.
3. **Set `CORS_ORIGIN`** to the exact public URL of the UI. It's both the CORS and the CSRF allowlist. Rebuild the web image with the public API URL (`VITE_API_URL`), and set `API_ORIGIN` / `API_WS_ORIGIN` for the UI's Content-Security-Policy.
4. **Use strong, unique database passwords** for `POSTGRES_PASSWORD`, `READER_PASSWORD` and `APP_DB_PASSWORD` (e.g. `openssl rand -hex 24`).
   - Against your own Postgres, create the app role the way [`docker/postgres/setup-roles.sql`](docker/postgres/setup-roles.sql) does.
   - Create the monitoring role on your real database with only `pg_monitor` and `CONNECT`, as in [`docker/postgres/init.sql`](docker/postgres/init.sql).
5. **Don't publish the Postgres port.** It's bound to 127.0.0.1 by default; remove the `ports:` mapping from the `postgres` service unless you need it.
6. **Keep dependencies current.** CI runs `npm audit --audit-level=high` on every push, and Dependabot opens weekly update PRs.

## Known limitations

- **Alert notifications.** They are delivered in the UI only (toast, bell, history). There's no email, Slack or webhook delivery yet.
- **Login brute-force limit.** It's held in memory per server process. Run one API instance, or put a shared rate limiter in front of it.
- **Query text on the Queries page.** pgPulse shows normalised statement text from `pg_stat_statements`. Literal values are replaced with `$1`, `$2`…, but table and column names are visible to every logged-in user.
- **Query text on the Activity page.** This is the live text from `pg_stat_activity`, so it **does** contain literal values (an email in a `WHERE`, for example) unless your app uses bind parameters. Give accounts only to people who may see that.
