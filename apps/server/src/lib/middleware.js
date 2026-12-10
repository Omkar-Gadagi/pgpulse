// Express middleware for authentication, authorization, CSRF and validation.
import { parseCookie as parseCookies } from 'cookie';
import { config } from '../config.js';
import { SESSION_COOKIE, userForToken } from './auth.js';
import { describeError } from './errors.js';

export function readSessionToken(cookieHeader) {
  if (!cookieHeader) return null;
  return parseCookies(cookieHeader)[SESSION_COOKIE] ?? null;
}

/** Look up the session cookie and set req.user (or leave it undefined). Never rejects. */
export async function attachUser(req, _res, next) {
  try {
    const token = readSessionToken(req.headers.cookie);
    req.sessionToken = token;
    const user = token ? await userForToken(token) : null;
    if (user) req.user = user;
  } catch (err) {
    // We don't know whether this session is valid. Saying 401 would sign every
    // user out each time Postgres restarts, so protected routes answer 503.
    req.authUnavailable = true;
    console.warn('[auth] session lookup failed:', describeError(err));
  }
  next();
}

function rejectAnonymous(req, res) {
  if (req.authUnavailable) {
    return res.status(503).json({ error: "pgPulse can't reach its database right now. Try again shortly." });
  }
  return res.status(401).json({ error: 'Authentication required' });
}

/** 401 unless logged in (503 if sessions can't be checked). */
export function requireAuth(req, res, next) {
  if (!req.user) return rejectAnonymous(req, res);
  next();
}

/** 403 unless the logged-in user has one of the given roles. Use after requireAuth. */
export function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.user) return rejectAnonymous(req, res);
    if (!roles.includes(req.user.role)) {
      return res.status(403).json({ error: 'You do not have permission to do this', requiredRole: roles });
    }
    next();
  };
}

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * CSRF protection, layer 2 (layer 1 is the SameSite=Lax cookie).
 * Browsers always send an Origin header on cross-origin writes, so a write
 * whose Origin isn't the pgPulse UI is rejected. Requests without an Origin
 * header come from non-browser clients (curl, scripts), which can't be
 * tricked into sending someone else's cookie, so they're allowed.
 */
export function checkOrigin(req, res, next) {
  if (SAFE_METHODS.has(req.method)) return next();
  const origin = req.headers.origin;
  if (origin && !config.corsOrigins.includes(origin.replace(/\/$/, ''))) {
    return res.status(403).json({ error: 'Cross-origin request rejected' });
  }
  next();
}

/**
 * Validate req[part] against a zod schema; on success replace it with the
 * parsed (typed, trimmed, defaulted) value. 400 with field errors otherwise.
 */
export function validate(schema, part = 'body') {
  return (req, res, next) => {
    const result = schema.safeParse(req[part] ?? {});
    if (!result.success) {
      return res.status(400).json({
        error: 'Invalid request',
        fields: result.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
      });
    }
    // Express 5 makes req.query a getter, so keep parsed values on req.valid
    req.valid = { ...(req.valid ?? {}), [part]: result.data };
    next();
  };
}
