// Authentication: login, logout, current user, change own password.
//
//   POST /api/auth/login     { email, password } → sets the session cookie
//   POST /api/auth/logout    → revokes the session, clears the cookie
//   GET  /api/auth/me        → { user }
//   POST /api/auth/password  { currentPassword, newPassword }
import { Router } from 'express';
import { rateLimit, ipKeyGenerator } from 'express-rate-limit';
import { z } from 'zod';
import { config } from '../config.js';
import {
  SESSION_COOKIE,
  authenticate,
  createSession,
  deleteSession,
  deleteUserSessions,
  sessionCookieOptions,
  setPassword,
  toPublicUser,
} from '../lib/auth.js';
import { requireAuth, validate } from '../lib/middleware.js';
import {
  MAX_PASSWORD_LENGTH,
  MIN_PASSWORD_LENGTH,
  PUBLIC_PASSWORD_MESSAGE,
  isPublicPassword,
  verifyPassword,
} from '../lib/password.js';

export const authRouter = Router();

const loginSchema = z.object({
  email: z.string().trim().min(3).max(254),
  password: z.string().min(1).max(MAX_PASSWORD_LENGTH),
});

const passwordSchema = z.object({
  currentPassword: z.string().min(1).max(MAX_PASSWORD_LENGTH),
  newPassword: z
    .string()
    .min(MIN_PASSWORD_LENGTH, `Use at least ${MIN_PASSWORD_LENGTH} characters`)
    .max(MAX_PASSWORD_LENGTH)
    .refine((p) => !isPublicPassword(p), PUBLIC_PASSWORD_MESSAGE),
});

// Brute-force protection: N failed attempts per IP + email per 15 minutes.
// Successful logins don't count, so a user who gets it right isn't locked out.
const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: config.loginRateLimit,
  skipSuccessfulRequests: true,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  keyGenerator: (req) => `${ipKeyGenerator(req.ip ?? '')}:${String(req.body?.email ?? '').toLowerCase()}`,
  handler: (_req, res) =>
    res.status(429).json({ error: 'Too many failed login attempts. Try again in 15 minutes.' }),
});

// Password spraying: one IP trying a few passwords on MANY accounts never hits the
// per-account limit above, and every attempt costs ~100 ms of scrypt.
const ipLoginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: config.loginRateLimit * 5,
  skipSuccessfulRequests: true,
  standardHeaders: false,
  legacyHeaders: false,
  handler: (_req, res) =>
    res.status(429).json({ error: 'Too many failed login attempts. Try again in 15 minutes.' }),
});

// Someone holding a stolen session could otherwise guess the current password
// (and take the account over for good) as fast as scrypt allows.
const passwordChangeLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 5,
  skipSuccessfulRequests: true,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  keyGenerator: (req) => `user:${req.user.id}`, // requireAuth has already run
  handler: (_req, res) =>
    res.status(429).json({ error: 'Too many failed attempts. Try again in 15 minutes.' }),
});

authRouter.post('/auth/login', ipLoginLimiter, loginLimiter, validate(loginSchema), async (req, res) => {
  const { email, password } = req.valid.body;
  const user = await authenticate(email, password);
  if (!user) {
    // Same message whether the email or the password was wrong
    return res.status(401).json({ error: 'Invalid email or password' });
  }
  // A new login always gets a new token; the one this browser had (if any) is ended
  if (req.sessionToken) await deleteSession(req.sessionToken);
  const { token, ttlSeconds } = await createSession(user.id, {
    userAgent: req.headers['user-agent'],
    ip: req.ip,
  });
  res.cookie(SESSION_COOKIE, token, sessionCookieOptions(ttlSeconds * 1000));
  res.json({ user: toPublicUser(user) });
});

authRouter.post('/auth/logout', async (req, res) => {
  // Clear the cookie first: even if the database is down, this browser is signed out
  res.clearCookie(SESSION_COOKIE, { ...sessionCookieOptions(0), maxAge: undefined });
  await deleteSession(req.sessionToken);
  res.status(204).end();
});

authRouter.get('/auth/me', requireAuth, (req, res) => {
  res.json({ user: toPublicUser(req.user) });
});

authRouter.post('/auth/password', requireAuth, passwordChangeLimiter, validate(passwordSchema), async (req, res) => {
  const { currentPassword, newPassword } = req.valid.body;
  if (!(await verifyPassword(currentPassword, req.user.password_hash))) {
    return res.status(400).json({ error: 'Current password is incorrect', fields: [{ path: 'currentPassword', message: 'Incorrect' }] });
  }
  await setPassword(req.user.id, newPassword);
  // Sign out every OTHER session (e.g. a stolen cookie elsewhere); keep this one
  await deleteUserSessions(req.user.id, req.sessionToken);
  res.status(204).end();
});
