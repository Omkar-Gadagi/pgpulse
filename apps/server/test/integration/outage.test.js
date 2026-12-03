// What users see while pgPulse's own database is unreachable.
// Runs in its own process, pointed at a port where nothing listens.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';

process.env.NODE_ENV = 'test';
process.env.APP_DATABASE_URL = 'postgres://nobody:nothing@127.0.0.1:1/none';

const { createApp } = await import('../../src/app.js');
const { appPool } = await import('../../src/db/app.js');
const { targetPool } = await import('../../src/db/target.js');
const app = createApp({ collector: { latestFresh: () => null } });
const cookie = 'pgpulse_session=some-session-we-cannot-check-right-now';

after(() => Promise.all([appPool.end(), targetPool.end()]));

test('a session that cannot be checked gives 503, not 401 (which signs people out)', async () => {
  for (const path of ['/api/auth/me', '/api/queries', '/api/users']) {
    assert.equal((await request(app).get(path).set('Cookie', cookie)).status, 503, path);
  }
});

test('without a cookie it is still a plain 401', async () => {
  assert.equal((await request(app).get('/api/queries')).status, 401);
});

test('login answers 503 with a readable message instead of 500', async () => {
  const res = await request(app).post('/api/auth/login').send({ email: 'a@b.co', password: 'whatever-123' });
  assert.equal(res.status, 503);
  assert.match(res.body.error, /can't reach its database/);
});

test('logout still clears the cookie in this browser', async () => {
  const res = await request(app).post('/api/auth/logout').set('Cookie', cookie);
  assert.match(res.headers['set-cookie'][0], /pgpulse_session=;/);
});

test('health keeps answering', async () => {
  assert.equal((await request(app).get('/api/health').set('Cookie', cookie)).status, 200);
});
