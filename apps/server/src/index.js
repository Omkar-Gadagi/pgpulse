// pgPulse API entry point: prepares the app database, builds the Express app,
// attaches Socket.IO to the same HTTP server, starts the background jobs
// (history sampler, alert engine, session cleanup) and shuts down cleanly.
import http from 'node:http';
import { config, databaseName } from './config.js';
import { targetPool } from './db/target.js';
import { appPool } from './db/app.js';
import { migrateAppDb } from './db/migrate.js';
import { createApp } from './app.js';
import { attachSocket } from './socket.js';
import { startSampler } from './collectors/sampler.js';
import { seedDefaultRules, startAlertEngine } from './alerts/evaluator.js';
import { ensureBootstrapAdmin, pruneExpiredSessions } from './lib/auth.js';
import { describeError } from './lib/errors.js';

// Schema, first admin and default alert rules. If the app database isn't up yet
// we still start (health checks and the UI's "unreachable" banner need us) and
// keep retrying: giving up here would leave an instance nobody can log in to.
const SETUP_RETRY_MS = 5000;
let setupTimer = null;
async function setupAppDb() {
  try {
    await migrateAppDb();
    await ensureBootstrapAdmin();
    if (await seedDefaultRules()) console.log('[alerts] created default alert rules');
  } catch (err) {
    console.warn(`[app-db] setup failed, retrying in ${SETUP_RETRY_MS / 1000}s:`, describeError(err));
    setupTimer = setTimeout(setupAppDb, SETUP_RETRY_MS);
  }
}
await setupAppDb();

// One HTTP server shared by Express (REST) and Socket.IO (live updates).
// Order matters: Socket.IO must attach AFTER the server has its request
// handler, so it can route /socket.io/* to itself and everything else to
// Express. The overview route reaches the collector through a small proxy
// because the collector is created by attachSocket.
let live;
const app = createApp({
  collector: { latestFresh: () => live.collector.latestFresh() },
  onAlertsChanged: () => live.broadcastAlertsChanged(),
});
const server = http.createServer(app);
live = attachSocket(server);

const sampler = startSampler({ intervalMs: config.sampleIntervalMs, collector: live.collector });
const alerts = startAlertEngine({
  intervalMs: config.alertIntervalMs,
  collector: live.collector,
  onEvent: (event) => live.broadcastAlert(event),
});
const sessionCleanup = setInterval(() => pruneExpiredSessions().catch(() => {}), 3_600_000);

// Friendly message for the most common startup failure instead of a stack trace.
server.on('error', (err) => {
  if (err.code === 'EADDRINUSE') {
    console.error(
      `[api] port ${config.port} is already in use. Is another pgPulse server running?\n` +
        `      Stop it, or set SERVER_PORT in .env to a free port.`,
    );
  } else {
    console.error('[api] server error:', err);
  }
  process.exit(1);
});

server.listen(config.port, () => {
  console.log(`[api] listening on http://localhost:${config.port}`);
  console.log(`[api] monitoring database "${databaseName(config.targetDatabaseUrl)}"`);
  console.log(`[sampler] saving a history sample every ${config.sampleIntervalMs / 1000}s`);
  console.log(`[alerts] evaluating rules every ${config.alertIntervalMs / 1000}s`);
  if (!config.cookieSecure && config.isProduction) {
    console.warn('[auth] COOKIE_SECURE is off: enable it when serving over HTTPS');
  }
});

// ── Graceful shutdown ────────────────────────────────────────
// Stop timers and sockets, then close both pools so Postgres sees clean
// disconnects instead of dropped sockets.
let shuttingDown = false;
async function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`[api] ${signal} received, shutting down`);
  clearTimeout(setupTimer);
  sampler.stop();
  alerts.stop();
  clearInterval(sessionCleanup);
  live.stop();
  live.io.close(); // disconnects sockets and closes the HTTP server
  await Promise.allSettled([targetPool.end(), appPool.end()]);
  process.exit(0);
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
