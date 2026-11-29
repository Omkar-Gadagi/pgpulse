// Users and sessions.
//
// Session design: opaque random token in an httpOnly cookie; the database
// keeps only its SHA-256 hash. Revoking = deleting the row, so logout and
// "remove user" take effect immediately (unlike a stateless JWT).
import { createHash, randomBytes } from 'node:crypto';
import { appQuery } from '../db/app.js';
import { config } from '../config.js';
import { getDummyHash, hashPassword, verifyPassword } from './password.js';

export const SESSION_COOKIE = 'pgpulse_session';
export const ROLES = Object.freeze(['admin', 'viewer']);

const sha256 = (value) => createHash('sha256').update(value).digest('hex');

/** Public shape of a user: never includes the password hash. */
export function toPublicUser(row) {
  return {
    id: String(row.id),
    email: row.email,
    role: row.role,
    createdAt: row.created_at?.toISOString?.() ?? row.created_at ?? null,
    lastLoginAt: row.last_login_at?.toISOString?.() ?? row.last_login_at ?? null,
  };
}

export function sessionCookieOptions(maxAgeSeconds) {
  return {
    httpOnly: true, // not readable by JavaScript → XSS can't steal it
    sameSite: 'lax', // not sent on cross-site POSTs (CSRF layer 1; Origin check is layer 2)
    secure: config.cookieSecure, // HTTPS only when enabled
    path: '/',
    maxAge: maxAgeSeconds,
  };
}

// ── Users ────────────────────────────────────────────────────

export async function findUserByEmail(email) {
  const { rows } = await appQuery('SELECT * FROM users WHERE lower(email) = lower($1)', [email]);
  return rows[0] ?? null;
}

export async function createUser({ email, password, role }) {
  const passwordHash = await hashPassword(password);
  const { rows } = await appQuery(
    'INSERT INTO users (email, password_hash, role) VALUES ($1, $2, $3) RETURNING *',
    [email.trim(), passwordHash, role],
  );
  return rows[0];
}

export async function listUsers() {
  const { rows } = await appQuery('SELECT * FROM users ORDER BY created_at');
  return rows.map(toPublicUser);
}

export async function countAdmins() {
  const { rows } = await appQuery("SELECT count(*)::int AS n FROM users WHERE role = 'admin'");
  return rows[0].n;
}

/**
 * Check credentials. Always runs one scrypt verification, even for unknown
 * emails, so response time doesn't reveal which accounts exist.
 */
export async function authenticate(email, password) {
  const user = await findUserByEmail(email);
  const ok = await verifyPassword(password, user?.password_hash ?? (await getDummyHash()));
  if (!user || !ok) return null;
  await appQuery('UPDATE users SET last_login_at = now() WHERE id = $1', [user.id]);
  return user;
}

export async function setPassword(userId, password) {
  const passwordHash = await hashPassword(password);
  await appQuery('UPDATE users SET password_hash = $2 WHERE id = $1', [userId, passwordHash]);
}

/** First start with an empty users table: create the admin from ADMIN_EMAIL / ADMIN_PASSWORD. */
export async function ensureBootstrapAdmin(log = console) {
  const { rows } = await appQuery('SELECT count(*)::int AS n FROM users');
  if (rows[0].n > 0) return false;
  if (!config.adminEmail || !config.adminPassword) {
    log.warn('[auth] no users exist and ADMIN_EMAIL / ADMIN_PASSWORD are not set: nobody can log in');
    return false;
  }
  await createUser({ email: config.adminEmail, password: config.adminPassword, role: 'admin' });
  log.log(`[auth] created initial admin ${config.adminEmail}`);
  return true;
}

// ── Sessions ─────────────────────────────────────────────────

export async function createSession(userId, { userAgent, ip } = {}) {
  const token = randomBytes(32).toString('base64url'); // 256 bits
  const ttlSeconds = config.sessionTtlHours * 3600;
  await appQuery(
    `INSERT INTO sessions (token_hash, user_id, expires_at, user_agent, ip)
     VALUES ($1, $2, now() + make_interval(secs => $3), $4, $5)`,
    [sha256(token), userId, ttlSeconds, userAgent?.slice(0, 300) ?? null, ip ?? null],
  );
  return { token, ttlSeconds };
}

/** The user behind a session token, or null if missing/expired/revoked. */
export async function userForToken(token) {
  if (!token || typeof token !== 'string' || token.length > 100) return null;
  const { rows } = await appQuery(
    `SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id
     WHERE s.token_hash = $1 AND s.expires_at > now()`,
    [sha256(token)],
  );
  return rows[0] ?? null;
}

export async function deleteSession(token) {
  if (!token) return;
  await appQuery('DELETE FROM sessions WHERE token_hash = $1', [sha256(token)]);
}

/** Log a user out everywhere (password change, role change, removal). */
export async function deleteUserSessions(userId, exceptToken = null) {
  if (exceptToken) {
    await appQuery('DELETE FROM sessions WHERE user_id = $1 AND token_hash <> $2', [userId, sha256(exceptToken)]);
  } else {
    await appQuery('DELETE FROM sessions WHERE user_id = $1', [userId]);
  }
}

export async function pruneExpiredSessions() {
  await appQuery('DELETE FROM sessions WHERE expires_at <= now()');
}
