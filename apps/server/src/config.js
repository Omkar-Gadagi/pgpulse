// Central place for every setting the server reads from the environment.
// The rest of the code imports `config` and never touches process.env directly.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

// Load the repo-root .env (two levels up from apps/server/src).
// dotenv never overwrites variables that already exist, so inside Docker
// (and in tests) the values passed in the environment win over the file.
const here = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(here, '../../../.env'), quiet: true });

function required(name) {
  const value = process.env[name];
  if (!value) {
    throw new Error(`Missing required environment variable ${name} (see .env.example)`);
  }
  return value;
}

function integer(name, fallback) {
  const raw = process.env[name];
  if (raw === undefined || raw === '') return fallback;
  const value = Number.parseInt(raw, 10);
  if (Number.isNaN(value)) {
    throw new Error(`Environment variable ${name} must be an integer, got "${raw}"`);
  }
  return value;
}

function boolean(name, fallback) {
  const raw = process.env[name];
  if (raw === undefined || raw === '') return fallback;
  return ['1', 'true', 'yes', 'on'].includes(raw.toLowerCase());
}

const isProduction = process.env.NODE_ENV === 'production';

/**
 * TRUST_PROXY: a hop count (1) or addresses/subnets of the proxy ("10.0.0.0/8").
 * "true" would trust every X-Forwarded-For header, so any client could pick its
 * own IP and dodge the rate limits; it is read as 1 hop instead.
 */
function trustProxy() {
  const raw = (process.env.TRUST_PROXY || '').trim();
  if (!raw || raw === 'false' || raw === '0') return false;
  if (/^\d+$/.test(raw)) return Number(raw);
  if (raw === 'true') {
    console.warn('[config] TRUST_PROXY=true trusts any X-Forwarded-For header; using 1 hop instead');
    return 1;
  }
  return raw;
}

export const config = Object.freeze({
  isProduction,
  isTest: process.env.NODE_ENV === 'test',
  port: integer('SERVER_PORT', 4000),
  /** Express "trust proxy" setting, or false (see trustProxy above) */
  trustProxy: trustProxy(),
  /** Browser origins allowed to call the API (comma-separated). Also the CSRF allowlist. */
  corsOrigins: (process.env.CORS_ORIGIN || 'http://localhost:5173')
    .split(',')
    .map((o) => o.trim().replace(/\/$/, ''))
    .filter(Boolean),

  // Monitored database: read-only user, small pool, hard query timeout
  targetDatabaseUrl: required('TARGET_DATABASE_URL'),
  targetStatementTimeoutMs: integer('TARGET_STATEMENT_TIMEOUT_MS', 5000),
  targetPoolMax: 5,

  // pgPulse's own database (metric history, users, sessions, alerts)
  appDatabaseUrl: required('APP_DATABASE_URL'),

  collectIntervalMs: integer('COLLECT_INTERVAL_MS', 2000),
  sampleIntervalMs: integer('SAMPLE_INTERVAL_MS', 60000),
  alertIntervalMs: integer('ALERT_INTERVAL_MS', 10000),

  // ── PlanWise (optional): "Why is this slow?" in the query drawer ──
  planwiseUrl: (process.env.PLANWISE_URL || '').trim().replace(/\/+$/, ''),
  planwiseApiKey: process.env.PLANWISE_API_KEY || '',
  planwiseTimeoutMs: integer('PLANWISE_TIMEOUT_MS', 10000),

  // ── Authentication ──
  /** Created as the first admin when the users table is empty. */
  adminEmail: process.env.ADMIN_EMAIL || '',
  adminPassword: process.env.ADMIN_PASSWORD || '',
  sessionTtlHours: integer('SESSION_TTL_HOURS', 12),
  /** Send the session cookie only over HTTPS. Must be true behind TLS in production. */
  cookieSecure: boolean('COOKIE_SECURE', false),
  /** Failed logins allowed per IP + email per 15 minutes. */
  loginRateLimit: integer('LOGIN_RATE_LIMIT', 10),
});

// Database name only, for logs and the UI. Never log the full URL (it has the password).
export function databaseName(url) {
  try {
    return new URL(url).pathname.replace(/^\//, '') || 'unknown';
  } catch {
    return 'unknown';
  }
}

/** host:port of a connection URL, without credentials (for the Settings page). */
export function databaseHost(url) {
  try {
    const u = new URL(url);
    return u.port ? `${u.hostname}:${u.port}` : u.hostname;
  } catch {
    return 'unknown';
  }
}
