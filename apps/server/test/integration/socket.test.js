// Live connections must end when the session behind them ends.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { randomBytes } from 'node:crypto';
import http from 'node:http';
import { io as connectClient } from 'socket.io-client';

process.env.NODE_ENV = 'test';

const { createApp } = await import('../../src/app.js');
const { attachSocket } = await import('../../src/socket.js');
const { migrateAppDb } = await import('../../src/db/migrate.js');
const { appPool, appQuery } = await import('../../src/db/app.js');
const { targetPool } = await import('../../src/db/target.js');
const { createSession, createUser, deleteSession, deleteUserSessions } = await import('../../src/lib/auth.js');

const run = randomBytes(4).toString('hex');
let live;
let url;
let user;

before(async () => {
  await migrateAppDb();
  user = await createUser({ email: `sock-${run}@test.local`, password: `sock-pass-${run}-xyz`, role: 'viewer' });
  const server = http.createServer(createApp({ collector: { latestFresh: () => null } }));
  live = attachSocket(server);
  server.listen(0);
  await once(server, 'listening');
  url = `http://localhost:${server.address().port}`;
});

after(async () => {
  live.stop();
  await live.io.close();
  await appQuery('DELETE FROM users WHERE id = $1', [user.id]);
  await Promise.all([appPool.end(), targetPool.end()]);
});

function open(token, headers = {}) {
  const extraHeaders = { ...(token ? { cookie: `pgpulse_session=${token}` } : {}), ...headers };
  const socket = connectClient(url, { transports: ['websocket'], reconnection: false, forceNew: true, extraHeaders });
  return new Promise((resolve, reject) => {
    socket.on('connect', () => resolve(socket));
    socket.on('connect_error', reject);
  });
}

const ends = (socket) =>
  Promise.race([
    new Promise((r) => socket.on('disconnect', () => r(true))),
    new Promise((r) => setTimeout(r, 1500, false)),
  ]);

test('refuses connections without a session or from another site', async () => {
  await assert.rejects(open(null), /unauthorized/);
  const { token } = await createSession(user.id);
  await assert.rejects(open(token, { origin: 'https://evil.example' }), /forbidden origin/);
});

test('logging out closes that session only', async () => {
  const a = await createSession(user.id);
  const b = await createSession(user.id);
  const [socketA, socketB] = [await open(a.token), await open(b.token)];
  const closed = ends(socketA);
  await deleteSession(a.token);
  assert.equal(await closed, true);
  assert.equal(socketB.connected, true);
  socketB.close();
});

test('a password change closes the other sessions and keeps the current one', async () => {
  const mine = await createSession(user.id);
  const other = await createSession(user.id);
  const [socketMine, socketOther] = [await open(mine.token), await open(other.token)];
  const closed = ends(socketOther);
  await deleteUserSessions(user.id, mine.token);
  assert.equal(await closed, true);
  assert.equal(socketMine.connected, true);

  const closedToo = ends(socketMine);
  await deleteUserSessions(user.id); // user removed
  assert.equal(await closedToo, true);
});
