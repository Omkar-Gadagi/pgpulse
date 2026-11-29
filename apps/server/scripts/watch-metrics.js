// Tiny terminal client for the live dashboard feed.
//   npm run watch:metrics                      (defaults to http://localhost:4000)
//   node scripts/watch-metrics.js http://host:4000
// Logs in with ADMIN_EMAIL / ADMIN_PASSWORD from the repo .env (or the
// environment), then subscribes to the dashboard room and prints updates.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { io } from 'socket.io-client';

const here = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(here, '../../../.env'), quiet: true });

const url = process.argv[2] || process.env.API_URL || 'http://localhost:4000';
const email = process.env.WATCH_EMAIL || process.env.ADMIN_EMAIL;
const password = process.env.WATCH_PASSWORD || process.env.ADMIN_PASSWORD;

async function login() {
  const res = await fetch(`${url}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(`login failed (${res.status}): ${body.error ?? 'unknown error'}`);
  }
  // "pgpulse_session=<token>; Max-Age=...; HttpOnly" → "pgpulse_session=<token>"
  return res.headers.get('set-cookie').split(';')[0];
}

const fmtBytes = (b) => `${(b / 1024 / 1024).toFixed(0)} MB`;
const fmtPct = (r) => (r === null ? '  n/a ' : `${(r * 100).toFixed(2)}%`);
const fmtTps = (t) => (t === null ? '   n/a' : t.toFixed(1).padStart(7));

let cookie;
try {
  cookie = await login();
} catch (err) {
  console.error(`Could not log in to ${url} as ${email}: ${err.message}`);
  console.error('Set ADMIN_EMAIL / ADMIN_PASSWORD (or WATCH_EMAIL / WATCH_PASSWORD) in .env.');
  process.exit(1);
}

const socket = io(url, { transports: ['websocket'], extraHeaders: { cookie } });

socket.on('connect', () => {
  console.log(`connected to ${url} as ${email}, subscribing to dashboard...`);
  socket.emit('dashboard:subscribe');
});

socket.on('metrics:update', (m) => {
  const c = m.connections;
  const time = new Date(m.ts).toLocaleTimeString();
  console.log(
    `${time}  tps ${fmtTps(m.tps)}  cache ${fmtPct(m.cacheHitRatio)}  ` +
      `conns ${c.active} active / ${c.idle} idle / ${c.idleInTransaction} idle-tx / ${c.total} total  ` +
      `size ${fmtBytes(m.dbSizeBytes)}  longest ${m.longestQuerySeconds.toFixed(1)}s`,
  );
});

socket.on('queries:top', ({ queries }) => {
  console.log('  top queries by total time:');
  for (const q of queries) {
    const sql = q.query.replace(/\s+/g, ' ').slice(0, 60);
    console.log(`    ${String(q.percentOfTotal).padStart(6)}%  ${String(q.calls).padStart(8)} calls  ${sql}`);
  }
});

socket.on('alert:event', (e) => {
  console.log(`  [alert ${e.status.toUpperCase()}] (${e.severity}) ${e.ruleName}: ${e.message}`);
});

socket.on('target:status', (s) => {
  // Plain ASCII so it renders in every terminal (Windows PowerShell included)
  console.log(s.reachable ? '[up]   target reachable' : `[down] target UNREACHABLE: ${s.error}`);
});

socket.on('disconnect', (reason) => console.log(`disconnected: ${reason}`));
socket.on('connect_error', (err) => console.log(`connect error: ${err.message} (retrying)`));

process.on('SIGINT', () => {
  socket.emit('dashboard:unsubscribe');
  socket.close();
  process.exit(0);
});
