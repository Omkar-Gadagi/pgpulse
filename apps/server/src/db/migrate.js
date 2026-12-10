// Makes sure pgPulse's own schema exists in the app database.
// init.sql creates part of it on a fresh Docker volume, but running this on
// every startup means the server also works against an existing or external
// database, and picks up tables/columns added after the volume was created.
// Every statement is idempotent (IF NOT EXISTS), so running it twice is safe.
import { appQuery } from './app.js';

const STATEMENTS = [
  // ── Metric history ───────────────────────────────────────────
  `CREATE TABLE IF NOT EXISTS metric_samples (
     id                     BIGSERIAL PRIMARY KEY,
     captured_at            TIMESTAMPTZ NOT NULL DEFAULT now(),
     active_connections     INT,
     idle_connections       INT,
     total_connections      INT,
     tps                    NUMERIC,
     cache_hit_ratio        NUMERIC,
     db_size_bytes          BIGINT,
     longest_query_seconds  NUMERIC
   )`,
  `CREATE INDEX IF NOT EXISTS idx_metric_samples_captured_at
     ON metric_samples (captured_at)`,
  // Added after Part 1's original schema: feeds the "Connections by state" chart.
  `ALTER TABLE metric_samples
     ADD COLUMN IF NOT EXISTS idle_in_transaction_connections INT`,

  // ── Users & sessions ─────────────────────────────────────────
  `CREATE TABLE IF NOT EXISTS users (
     id             BIGSERIAL PRIMARY KEY,
     email          TEXT NOT NULL,
     -- scrypt$N$r$p$salt$hash (see lib/password.js); never the password itself
     password_hash  TEXT NOT NULL,
     role           TEXT NOT NULL CHECK (role IN ('admin', 'viewer')),
     created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
     last_login_at  TIMESTAMPTZ
   )`,
  // Case-insensitive uniqueness: Admin@x.com and admin@x.com are the same user
  `CREATE UNIQUE INDEX IF NOT EXISTS users_email_lower_key ON users (lower(email))`,
  `CREATE TABLE IF NOT EXISTS sessions (
     -- SHA-256 of the cookie token: a leaked table can't be replayed as cookies
     token_hash  TEXT PRIMARY KEY,
     user_id     BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
     created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
     expires_at  TIMESTAMPTZ NOT NULL,
     user_agent  TEXT,
     ip          TEXT
   )`,
  // Set at login when the password is one printed in .env.example
  `ALTER TABLE users ADD COLUMN IF NOT EXISTS must_change_password BOOLEAN NOT NULL DEFAULT false`,
  `CREATE INDEX IF NOT EXISTS sessions_user_id_idx ON sessions (user_id)`,
  `CREATE INDEX IF NOT EXISTS sessions_expires_at_idx ON sessions (expires_at)`,

  // ── Alerts ───────────────────────────────────────────────────
  `CREATE TABLE IF NOT EXISTS alert_rules (
     id                BIGSERIAL PRIMARY KEY,
     name              TEXT NOT NULL,
     metric            TEXT NOT NULL,
     operator          TEXT NOT NULL CHECK (operator IN ('>', '<')),
     threshold         NUMERIC NOT NULL,
     -- condition must hold this long before the alert fires (0 = immediately)
     duration_seconds  INT NOT NULL DEFAULT 0 CHECK (duration_seconds >= 0),
     severity          TEXT NOT NULL CHECK (severity IN ('warning', 'critical')),
     enabled           BOOLEAN NOT NULL DEFAULT true,
     created_by        BIGINT REFERENCES users(id) ON DELETE SET NULL,
     created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
     updated_at        TIMESTAMPTZ NOT NULL DEFAULT now()
   )`,
  `CREATE TABLE IF NOT EXISTS alert_events (
     id            BIGSERIAL PRIMARY KEY,
     rule_id       BIGINT NOT NULL REFERENCES alert_rules(id) ON DELETE CASCADE,
     status        TEXT NOT NULL CHECK (status IN ('firing', 'resolved')),
     severity      TEXT NOT NULL,
     value         NUMERIC,
     peak_value    NUMERIC,
     message       TEXT NOT NULL,
     started_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
     resolved_at   TIMESTAMPTZ
   )`,
  `CREATE INDEX IF NOT EXISTS alert_events_started_at_idx ON alert_events (started_at DESC)`,
  // At most one open (firing) event per rule
  `CREATE UNIQUE INDEX IF NOT EXISTS alert_events_one_firing_per_rule
     ON alert_events (rule_id) WHERE status = 'firing'`,
];

export async function migrateAppDb() {
  for (const sql of STATEMENTS) {
    await appQuery(sql);
  }
}
