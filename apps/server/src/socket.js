// Socket.IO: pushes live dashboard metrics to browsers.
//
// Clients join the "dashboard" room with `dashboard:subscribe`. The collector
// runs only while that room has at least one member, so an idle pgPulse puts
// zero load on the monitored database.
//
// Events
//   client → server  dashboard:subscribe | dashboard:unsubscribe
//   server → client  metrics:update  { ts, connections, tps, cacheHitRatio, dbSizeBytes, longestQuerySeconds }
//                    queries:top     { ts, queries: [top 5 by total time] }  every 10s
//                    target:status   { reachable, error? }
//                    alert:event     a firing or resolved alert (sent to every logged-in client)
//                    alerts:changed  rules were created, edited or deleted: refetch
//
// Authentication: the handshake must carry a valid session cookie (same one
// the REST API uses); otherwise the connection is refused with "unauthorized".
import { Server } from 'socket.io';
import { config } from './config.js';
import { createCollector } from './collectors/overview.js';
import { listQueries } from './collectors/queries.js';
import { describeError } from './lib/errors.js';
import { createLoop } from './lib/loop.js';
import { hashToken, sessionEvents, userForToken, validSessionHashes } from './lib/auth.js';
import { readSessionToken } from './lib/middleware.js';

const DASHBOARD_ROOM = 'dashboard';
/** How often open sockets are checked for expired sessions. */
const SESSION_RECHECK_MS = 30_000;
const TOP_QUERIES_INTERVAL_MS = 10_000;
const TOP_QUERIES_LIMIT = 5;

export function attachSocket(httpServer) {
  const io = new Server(httpServer, {
    // credentials: true lets the browser send the session cookie on the handshake
    cors: { origin: config.corsOrigins, credentials: true },
    // Clients only send tiny subscribe messages; the 1 MB default invites abuse
    maxHttpBufferSize: 10_000,
  });

  // Every connection must belong to a logged-in user. The Origin check
  // mirrors the REST CSRF rule (cross-site WebSocket hijacking).
  io.use(async (socket, next) => {
    try {
      const origin = socket.handshake.headers.origin;
      if (origin && !config.corsOrigins.includes(origin.replace(/\/$/, ''))) {
        return next(new Error('forbidden origin'));
      }
      const token = readSessionToken(socket.handshake.headers.cookie);
      const user = await userForToken(token);
      if (!user) return next(new Error('unauthorized'));
      socket.data.userId = String(user.id);
      socket.data.tokenHash = hashToken(token);
      next();
    } catch (err) {
      next(new Error(`unavailable: ${describeError(err)}`));
    }
  });

  // ── End sockets whose session ended ──
  // The handshake only proves the session was valid at connect time.
  function disconnectWhere(predicate) {
    for (const socket of io.sockets.sockets.values()) {
      if (predicate(socket.data)) socket.disconnect(true);
    }
  }

  // Logout, password change, removed user: immediately
  const onRevoked = ({ tokenHash, userId, exceptTokenHash }) =>
    disconnectWhere((d) =>
      tokenHash ? d.tokenHash === tokenHash : d.userId === userId && d.tokenHash !== exceptTokenHash,
    );
  sessionEvents.on('revoked', onRevoked);

  // Expired sessions (and ones revoked by another server process): every 30s
  const recheck = createLoop(async () => {
    const hashes = [...new Set([...io.sockets.sockets.values()].map((s) => s.data.tokenHash))];
    if (hashes.length === 0) return;
    try {
      const valid = await validSessionHashes(hashes);
      disconnectWhere((d) => hashes.includes(d.tokenHash) && !valid.has(d.tokenHash));
    } catch (err) {
      console.warn('[auth] socket session check skipped:', describeError(err)); // DB down: keep them
    }
  }, SESSION_RECHECK_MS);
  recheck.start();

  // Last known reachability, so new subscribers get it straight away and we
  // only broadcast when it actually changes.
  let targetStatus = { reachable: null };

  function setTargetStatus(next) {
    const changed =
      next.reachable !== targetStatus.reachable || next.error !== targetStatus.error;
    targetStatus = next;
    if (changed) io.to(DASHBOARD_ROOM).emit('target:status', targetStatus);
  }

  const collector = createCollector({
    intervalMs: config.collectIntervalMs,
    onSnapshot(snapshot) {
      setTargetStatus({ reachable: true });
      io.to(DASHBOARD_ROOM).emit('metrics:update', snapshot);
    },
    onError(err) {
      const message = describeError(err);
      console.warn('[collector] target unreachable:', message);
      setTargetStatus({ reachable: false, error: message });
    },
  });

  // ── Top-5 slow queries feed (slower cadence: pg_stat_statements is heavier) ──
  let latestTop = null;

  const topQueries = createLoop(async (isCurrent) => {
    try {
      const { queries } = await listQueries({ sort: 'total_time', limit: TOP_QUERIES_LIMIT });
      if (!isCurrent()) return;
      latestTop = { ts: new Date().toISOString(), queries };
      io.to(DASHBOARD_ROOM).emit('queries:top', latestTop);
    } catch (err) {
      // Reachability is already reported by the overview collector.
      console.warn('[queries:top] skipped:', describeError(err));
    }
  }, TOP_QUERIES_INTERVAL_MS);

  const roomSize = () => io.sockets.adapter.rooms.get(DASHBOARD_ROOM)?.size ?? 0;

  // Start/stop both feeds whenever the room's membership changes.
  // The adapter fires leave-room on disconnect too, so closed tabs are handled.
  function syncCollector() {
    const watchers = roomSize();
    if (watchers > 0 && !collector.isRunning()) {
      console.log('[collector] started (first dashboard subscriber)');
      collector.start();
      topQueries.start();
    } else if (watchers === 0 && collector.isRunning()) {
      console.log('[collector] stopped (no dashboard subscribers)');
      collector.stop();
      topQueries.stop();
      latestTop = null; // don't show the next visitor an hours-old list
      targetStatus = { reachable: null };
    }
  }
  io.sockets.adapter.on('join-room', (room) => room === DASHBOARD_ROOM && syncCollector());
  io.sockets.adapter.on('leave-room', (room) => room === DASHBOARD_ROOM && syncCollector());

  io.on('connection', (socket) => {
    socket.on('dashboard:subscribe', () => {
      socket.join(DASHBOARD_ROOM);
      // Don't make a new subscriber wait up to 2s for the first numbers.
      if (targetStatus.reachable !== null) socket.emit('target:status', targetStatus);
      const latest = collector.latestFresh();
      if (latest) socket.emit('metrics:update', latest);
      if (latestTop) socket.emit('queries:top', latestTop);
    });

    socket.on('dashboard:unsubscribe', () => {
      socket.leave(DASHBOARD_ROOM);
    });
  });

  return {
    io,
    collector,
    /** Push an alert event to every connected (= logged-in) client. */
    broadcastAlert(event) {
      io.emit('alert:event', event);
    },
    /** Rules changed: every open browser refetches rules and firing alerts. */
    broadcastAlertsChanged() {
      io.emit('alerts:changed');
    },
    stop() {
      recheck.stop();
      sessionEvents.off('revoked', onRevoked);
      collector.stop();
      topQueries.stop();
    },
  };
}
