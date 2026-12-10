// Builds the Express app: security middleware, routes, error handling.
// Kept separate from index.js (which starts timers and listens on a port)
// so integration tests can exercise the real app with supertest.
//
// Request pipeline:
//   helmet → CORS (credentials, allowlist) → JSON body (10 kB max) → rate limit
//   → attachUser (session cookie) → checkOrigin (CSRF) → routes → 404 → errors
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { rateLimit } from 'express-rate-limit';
import { config } from './config.js';
import { attachUser, checkOrigin, requireAuth } from './lib/middleware.js';
import { describeError, isConnectionError } from './lib/errors.js';
import { healthRouter } from './routes/health.js';
import { authRouter } from './routes/auth.js';
import { usersRouter } from './routes/users.js';
import { createOverviewRouter } from './routes/overview.js';
import { queriesRouter } from './routes/queries.js';
import { metricsRouter } from './routes/metrics.js';
import { activityRouter } from './routes/activity.js';
import { tablesRouter } from './routes/tables.js';
import { createAlertsRouter } from './routes/alerts.js';
import { settingsRouter } from './routes/settings.js';

/**
 * @param {{ collector: { latestFresh: () => object|null }, onAlertsChanged?: () => void }} deps
 *   onAlertsChanged: called after a rule is created, edited or deleted
 */
export function createApp({ collector, onAlertsChanged = () => {} }) {
  const app = express();

  app.disable('x-powered-by');
  // Behind a reverse proxy, set TRUST_PROXY (e.g. 1) so req.ip is the client, not the proxy
  if (config.trustProxy !== false) app.set('trust proxy', config.trustProxy);

  // Security headers. The API only serves JSON, so the strictest CSP is fine.
  // CORP "same-site" lets the UI on another port of the same host fetch it.
  app.use(
    helmet({
      contentSecurityPolicy: {
        useDefaults: false, // the browser-page defaults (fonts, styles…) make no sense for JSON
        directives: { defaultSrc: ["'none'"], frameAncestors: ["'none'"] },
      },
      crossOriginResourcePolicy: { policy: 'same-site' },
      xFrameOptions: { action: 'deny' }, // nothing here is meant to be framed
      // HSTS only means something over HTTPS; same switch as the Secure cookie flag
      strictTransportSecurity: config.cookieSecure,
    }),
  );
  // credentials: true → the browser may send the session cookie; only to allowlisted origins
  app.use(cors({ origin: config.corsOrigins, credentials: true }));
  app.use(express.json({ limit: '10kb' }));

  // Coarse per-IP limit for the whole API (the UI polls a few endpoints every few seconds)
  if (!config.isTest) {
    app.use(
      '/api',
      rateLimit({ windowMs: 60_000, limit: 600, standardHeaders: 'draft-8', legacyHeaders: false }),
    );
  }

  // Responses are per-user and live: never let a browser or proxy keep a copy
  app.use('/api', (_req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });

  app.use('/api', attachUser);
  app.use('/api', checkOrigin);

  // ── Public ──
  app.use('/api', healthRouter);
  app.use('/api', authRouter); // /auth/me and /auth/password guard themselves

  // ── Everything below requires a logged-in user ──
  app.use('/api', requireAuth);
  app.use('/api', usersRouter); // admin only (enforced inside)
  app.use('/api', createOverviewRouter(collector));
  app.use('/api', queriesRouter);
  app.use('/api', metricsRouter);
  app.use('/api', activityRouter);
  app.use('/api', tablesRouter);
  app.use('/api', createAlertsRouter({ onChange: onAlertsChanged })); // writes are admin only (enforced inside)
  app.use('/api', settingsRouter);

  // Unknown /api/* paths get JSON, not Express's default HTML page
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'Not found' });
  });

  // Express 5 forwards errors thrown in async handlers here automatically
  app.use((err, _req, res, _next) => {
    if (err.type === 'entity.too.large') return res.status(413).json({ error: 'Request body too large' });
    if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'Malformed JSON' });
    if (isConnectionError(err)) {
      console.warn('[api] database unreachable:', describeError(err));
      return res.status(503).json({ error: "pgPulse can't reach its database right now. Try again shortly." });
    }
    console.error('[api] unhandled error:', err);
    res.status(500).json({ error: 'Internal server error' });
  });

  return app;
}
