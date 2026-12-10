// Users and sessions.
//
// Session design: opaque random token in an httpOnly cookie; the database
// keeps only its SHA-256 hash. Revoking = deleting the row, so logout and
// "remove user" take effect immediately (unlike a stateless JWT).
import { EventEmitter } from 'node:events';
import { createHash, randomBytes } from 'node:crypto';
import { appPool, appQuery } from '../db/app.js';
import { config } from '../config.js';
import { MIN_PASSWORD_LENGTH, getDummyHash, hashPassword, isPublicPassword, needsRehash, verifyPassword } from './password.js';

export const SESSION_COOKIE = 'pgpulse_session';
export const ROLES = Object.freeze(['admin', 'viewer']);

const sha256 = (value) => createHash('sha256').update(value).digest('hex');
export const hashToken = sha256;

/**
 * Emits 'revoked' ({ tokenHash } | { userId, exceptTokenHash }) whenever sessions
 * are deleted, so open WebSockets can be closed too. A socket is only
 * authenticated when it connects; without this a removed user would keep
 * receiving live data for as long as the tab stays open.
 */
export const sessionEvents = new EventEmitter();

/** Public shape of a user: never includes the password hash. */
export function toPublicUser(row) {
  return {
    id: String(row.id),
    email: row.email,
    role: row.role,
    createdAt: row.created_at?.toISOString?.() ?? row.created_at ?? null,
    lastLoginAt: row.last_login_at?.toISOString?.() ?? row.last_login_at ?? null,
    /** Signed in with a password from .env.example: the UI asks them to change it */
    mustChangePassword: Boolean(row.must_change_password),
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

/**
 * Change or delete a user while guaranteeing at least one admin remains.
 * All admin rows are locked first, so two requests demoting the last two admins
 * run one after the other, and the second sees there's only one left.
 * (Counting first and updating afterwards let both through: zero admins.)
 *
 * @param {(client) => Promise<any>} change
 * @returns {Promise<{ outcome: 'ok'|'not_found'|'last_admin', result?: any }>}
 */
export async function changeUserKeepingAnAdmin(userId, { removesAdmin }, change) {
  const client = await appPool.connect();
  try {
    await client.query('BEGIN');
    const { rows: admins } = await client.query("SELECT id FROM users WHERE role = 'admin' ORDER BY id FOR UPDATE");
    const { rows } = await client.query('SELECT id FROM users WHERE id = $1 FOR UPDATE', [userId]);
    const isAdmin = admins.some((a) => String(a.id) === String(userId));
    let outcome = 'ok';
    let result;
    if (!rows[0]) outcome = 'not_found';
    else if (removesAdmin && isAdmin && admins.length <= 1) outcome = 'last_admin';
    else result = await change(client);
    await client.query(outcome === 'ok' ? 'COMMIT' : 'ROLLBACK');
    return { outcome, result };
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

/**
 * Check credentials. Always runs one scrypt verification, even for unknown
 * emails, so response time doesn't reveal which accounts exist.
 */
export async function authenticate(email, password) {
  const user = await findUserByEmail(email);
  const ok = await verifyPassword(password, user?.password_hash ?? (await getDummyHash()));
  if (!user || !ok) return null;
  // Upgrade hashes made with older scrypt settings while we have the password
  const newHash = needsRehash(user.password_hash) ? await hashPassword(password) : null;
  const { rows } = await appQuery(
    `UPDATE users SET last_login_at = now(), must_change_password = $2,
       password_hash = COALESCE($3, password_hash)
     WHERE id = $1 RETURNING *`,
    [user.id, isPublicPassword(password), newHash],
  );
  return rows[0] ?? user;
}

export async function setPassword(userId, password) {
  const passwordHash = await hashPassword(password);
  await appQuery('UPDATE users SET password_hash = $2, must_change_password = false WHERE id = $1', [userId, passwordHash]);
}

/** First start with an empty users table: create the admin from ADMIN_EMAIL / ADMIN_PASSWORD. */
export async function ensureBootstrapAdmin(log = console) {
  const { rows } = await appQuery('SELECT count(*)::int AS n FROM users');
  if (rows[0].n > 0) return false;
  if (!config.adminEmail || !config.adminPassword) {
    log.warn('[auth] no users exist and ADMIN_EMAIL / ADMIN_PASSWORD are not set: nobody can log in');
    return false;
  }
  if (config.adminPassword.length < MIN_PASSWORD_LENGTH) {
    log.warn(`[auth] ADMIN_PASSWORD must be at least ${MIN_PASSWORD_LENGTH} characters: admin not created, nobody can log in`);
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
  const tokenHash = sha256(token);
  await appQuery('DELETE FROM sessions WHERE token_hash = $1', [tokenHash]);
  sessionEvents.emit('revoked', { tokenHash });
}

/** Log a user out everywhere (password change, role change, removal). */
export async function deleteUserSessions(userId, exceptToken = null) {
  if (exceptToken) {
    await appQuery('DELETE FROM sessions WHERE user_id = $1 AND token_hash <> $2', [userId, sha256(exceptToken)]);
  } else {
    await appQuery('DELETE FROM sessions WHERE user_id = $1', [userId]);
  }
  sessionEvents.emit('revoked', { userId: String(userId), exceptTokenHash: exceptToken ? sha256(exceptToken) : null });
}

/** Which of these session hashes are still valid (not revoked, not expired)? */
export async function validSessionHashes(hashes) {
  const { rows } = await appQuery(
    'SELECT token_hash FROM sessions WHERE token_hash = ANY($1) AND expires_at > now()',
    [hashes],
  );
  return new Set(rows.map((r) => r.token_hash));
}

export async function pruneExpiredSessions() {
  await appQuery('DELETE FROM sessions WHERE expires_at <= now()');
}
