// Integration tests: the real Express app against the real databases.
// Needs TARGET_DATABASE_URL and APP_DATABASE_URL (the Docker demo or the CI
// Postgres service). Creates its own uniquely named users/rules and removes them.
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { createServer } from 'node:http';
import request from 'supertest';

// Must be set before the app (and its config) is imported
process.env.NODE_ENV = 'test';
process.env.LOGIN_RATE_LIMIT ??= '5';
process.env.CORS_ORIGIN ??= 'http://localhost:5173';

// A stand-in for PlanWise that records what pgPulse sends it
const planwiseCalls = [];
const planwise = createServer((req, res) => {
  let body = '';
  req.on('data', (chunk) => (body += chunk));
  req.on('end', () => {
    planwiseCalls.push({ url: req.url, auth: req.headers.authorization, body: JSON.parse(body) });
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ summary: { generic_plan: true, total_cost: 1 }, findings: [] }));
  });
});
await new Promise((resolve) => planwise.listen(0, '127.0.0.1', resolve));
process.env.PLANWISE_URL = `http://127.0.0.1:${planwise.address().port}`;
process.env.PLANWISE_API_KEY = 'pw_integration';

const { createApp } = await import('../../src/app.js');
const { migrateAppDb } = await import('../../src/db/migrate.js');
const { appQuery, appPool } = await import('../../src/db/app.js');
const { targetPool } = await import('../../src/db/target.js');
const { createUser } = await import('../../src/lib/auth.js');

const run = randomBytes(4).toString('hex');
const ADMIN = { email: `admin-${run}@test.local`, password: `admin-pass-${run}-xyz` };
const VIEWER = { email: `viewer-${run}@test.local`, password: `viewer-pass-${run}-xyz` };
const ORIGIN = 'http://localhost:5173';

const app = createApp({ collector: { latestFresh: () => null } });
let adminCookie;
let viewerCookie;

async function login({ email, password }) {
  const res = await request(app).post('/api/auth/login').send({ email, password });
  assert.equal(res.status, 200, `login ${email}: ${JSON.stringify(res.body)}`);
  return res.headers['set-cookie'][0].split(';')[0];
}

before(async () => {
  await migrateAppDb();
  await createUser({ ...ADMIN, role: 'admin' });
  await createUser({ ...VIEWER, role: 'viewer' });
  adminCookie = await login(ADMIN);
  viewerCookie = await login(VIEWER);
});

after(async () => {
  await appQuery("DELETE FROM alert_rules WHERE name LIKE $1", [`it-${run}%`]);
  await appQuery("DELETE FROM users WHERE email LIKE $1", [`%-${run}@test.local`]);
  await Promise.all([appPool.end(), targetPool.end()]);
  planwise.close();
});

describe('public endpoints', () => {
  test('health is public but hides target details from anonymous callers', async () => {
    const res = await request(app).get('/api/health');
    assert.equal(res.status, 200);
    assert.equal(res.body.ok, true);
    assert.equal(typeof res.body.targetReachable, 'boolean');
    assert.equal(res.body.database, undefined);
    assert.equal(res.body.postgresVersion, undefined);
  });

  test('health shows target details to logged-in users', async () => {
    const res = await request(app).get('/api/health').set('Cookie', viewerCookie);
    assert.equal(typeof res.body.database, 'string');
  });

  test('security headers are set', async () => {
    const res = await request(app).get('/api/health');
    assert.equal(res.headers['x-content-type-options'], 'nosniff');
    assert.match(res.headers['content-security-policy'], /default-src 'none'/);
    assert.equal(res.headers['cache-control'], 'no-store');
    assert.equal(res.headers['x-powered-by'], undefined);
  });
});

describe('authentication', () => {
  for (const path of ['/api/overview', '/api/queries', '/api/activity', '/api/tables', '/api/alerts/rules', '/api/settings', '/api/users', '/api/metrics/history']) {
    test(`${path} requires a session`, async () => {
      const res = await request(app).get(path);
      assert.equal(res.status, 401);
    });
  }

  test('wrong password and unknown email get the same answer', async () => {
    const wrong = await request(app).post('/api/auth/login').send({ email: ADMIN.email, password: 'nope-nope-nope' });
    const unknown = await request(app).post('/api/auth/login').send({ email: `ghost-${run}@test.local`, password: 'nope-nope-nope' });
    assert.equal(wrong.status, 401);
    assert.equal(unknown.status, 401);
    assert.deepEqual(wrong.body, unknown.body);
  });

  test('email matching is case-insensitive', async () => {
    await login({ email: ADMIN.email.toUpperCase(), password: ADMIN.password });
  });

  test('the session cookie is httpOnly and SameSite=Lax', async () => {
    const res = await request(app).post('/api/auth/login').send(ADMIN);
    const cookie = res.headers['set-cookie'][0];
    assert.match(cookie, /HttpOnly/);
    assert.match(cookie, /SameSite=Lax/);
    assert.doesNotMatch(JSON.stringify(res.body), /password_hash|passwordHash|scrypt\$/i, 'no password hash in the response');
    assert.equal(res.body.user.password_hash, undefined);
  });

  test('/auth/me returns the current user', async () => {
    const res = await request(app).get('/api/auth/me').set('Cookie', viewerCookie);
    assert.equal(res.body.user.email, VIEWER.email);
    assert.equal(res.body.user.role, 'viewer');
  });

  test('a forged session token is rejected', async () => {
    const res = await request(app).get('/api/queries').set('Cookie', 'pgpulse_session=forged-token');
    assert.equal(res.status, 401);
  });

  test('logout revokes the session server-side', async () => {
    const cookie = await login(VIEWER);
    assert.equal((await request(app).post('/api/auth/logout').set('Cookie', cookie)).status, 204);
    assert.equal((await request(app).get('/api/auth/me').set('Cookie', cookie)).status, 401);
  });

  test('repeated failed logins are rate limited', async () => {
    const email = `brute-${run}@test.local`;
    const statuses = [];
    for (let i = 0; i < 7; i++) {
      statuses.push((await request(app).post('/api/auth/login').send({ email, password: `guess-${i}` })).status);
    }
    assert.ok(statuses.includes(429), `expected a 429 in ${statuses}`);
  });

  test('changing your password signs out your other sessions', async () => {
    const email = `pw-${run}@test.local`;
    const oldPassword = `old-password-${run}`;
    await createUser({ email, password: oldPassword, role: 'viewer' });
    const sessionA = await login({ email, password: oldPassword });
    const sessionB = await login({ email, password: oldPassword });

    const wrong = await request(app).post('/api/auth/password').set('Cookie', sessionA).send({ currentPassword: 'wrong', newPassword: 'new-password-long-enough' });
    assert.equal(wrong.status, 400);

    const ok = await request(app).post('/api/auth/password').set('Cookie', sessionA).send({ currentPassword: oldPassword, newPassword: 'new-password-long-enough' });
    assert.equal(ok.status, 204);
    assert.equal((await request(app).get('/api/auth/me').set('Cookie', sessionA)).status, 200, 'current session kept');
    assert.equal((await request(app).get('/api/auth/me').set('Cookie', sessionB)).status, 401, 'other session revoked');
    await login({ email, password: 'new-password-long-enough' });
  });

  test('guessing the current password on the change form is rate limited', async () => {
    const email = `pwguess-${run}@test.local`;
    const password = `real-password-${run}`;
    await createUser({ email, password, role: 'viewer' });
    const cookie = await login({ email, password });
    const statuses = [];
    for (let i = 0; i < 7; i++) {
      const res = await request(app).post('/api/auth/password').set('Cookie', cookie).send({ currentPassword: `guess-${i}`, newPassword: 'another-long-password' });
      statuses.push(res.status);
    }
    assert.deepEqual(statuses.slice(0, 5), [400, 400, 400, 400, 400]);
    assert.equal(statuses.at(-1), 429);
  });

  test('signing in again ends the session this browser already had', async () => {
    const before = await login(VIEWER);
    const res = await request(app).post('/api/auth/login').set('Cookie', before).send(VIEWER);
    assert.equal(res.status, 200);
    assert.equal((await request(app).get('/api/auth/me').set('Cookie', before)).status, 401, 'old token revoked');
    const after = res.headers['set-cookie'][0].split(';')[0];
    assert.equal((await request(app).get('/api/auth/me').set('Cookie', after)).status, 200);
  });

  test('the password published in .env.example is flagged at login and cannot be chosen', async () => {
    const PUBLIC = 'change-me-admin-password';
    const email = `public-${run}@test.local`;
    await createUser({ email, password: PUBLIC, role: 'viewer' }); // as the first-start admin is
    const loginRes = await request(app).post('/api/auth/login').send({ email, password: PUBLIC });
    assert.equal(loginRes.body.user.mustChangePassword, true);
    const cookie = loginRes.headers['set-cookie'][0].split(';')[0];

    const same = await request(app).post('/api/auth/password').set('Cookie', cookie).send({ currentPassword: PUBLIC, newPassword: PUBLIC });
    assert.equal(same.status, 400);
    const created = await request(app).post('/api/users').set('Cookie', adminCookie).send({ email: `public2-${run}@test.local`, password: PUBLIC, role: 'viewer' });
    assert.equal(created.status, 400);

    const ok = await request(app).post('/api/auth/password').set('Cookie', cookie).send({ currentPassword: PUBLIC, newPassword: `private-password-${run}` });
    assert.equal(ok.status, 204);
    const me = await request(app).get('/api/auth/me').set('Cookie', cookie);
    assert.equal(me.body.user.mustChangePassword, false);
  });

  test('hashes made with older scrypt settings are upgraded at login', async () => {
    const { scrypt } = await import('node:crypto');
    const email = `rehash-${run}@test.local`;
    const password = `rehash-password-${run}`;
    const user = await createUser({ email, password, role: 'viewer' });
    const salt = Buffer.from('fedcba9876543210');
    const key = await new Promise((ok, fail) => scrypt(password, salt, 64, { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 }, (e, k) => (e ? fail(e) : ok(k))));
    await appQuery('UPDATE users SET password_hash = $2 WHERE id = $1', [user.id, ['scrypt', 32768, 8, 1, salt.toString('base64'), key.toString('base64')].join('$')]);

    await login({ email, password });
    const { rows } = await appQuery('SELECT password_hash FROM users WHERE id = $1', [user.id]);
    assert.match(rows[0].password_hash, /^scrypt\$32768\$8\$3\$/);
    await login({ email, password }); // and the new hash works
  });
});

describe('authorization', () => {
  test('viewers can read monitoring data', async () => {
    for (const path of ['/api/queries?limit=1', '/api/activity', '/api/tables', '/api/alerts/rules', '/api/settings']) {
      const res = await request(app).get(path).set('Cookie', viewerCookie);
      assert.equal(res.status, 200, path);
    }
  });

  test('viewers cannot manage users or alert rules', async () => {
    assert.equal((await request(app).get('/api/users').set('Cookie', viewerCookie)).status, 403);
    const rule = await request(app)
      .post('/api/alerts/rules')
      .set('Cookie', viewerCookie)
      .send({ name: `it-${run} x`, metric: 'tps', operator: '>', threshold: 1, durationSeconds: 0, severity: 'warning' });
    assert.equal(rule.status, 403);
  });

  test('admins manage users, with guard rails', async () => {
    const created = await request(app)
      .post('/api/users')
      .set('Cookie', adminCookie)
      .send({ email: `new-${run}@test.local`, password: 'a-long-password-1', role: 'viewer' });
    assert.equal(created.status, 201);
    assert.equal(created.body.user.password_hash, undefined);

    const dup = await request(app).post('/api/users').set('Cookie', adminCookie).send({ email: `NEW-${run}@test.local`, password: 'a-long-password-1', role: 'viewer' });
    assert.equal(dup.status, 409);

    const short = await request(app).post('/api/users').set('Cookie', adminCookie).send({ email: `x-${run}@test.local`, password: 'short', role: 'viewer' });
    assert.equal(short.status, 400);
    assert.equal(short.body.fields[0].path, 'password');

    const promoted = await request(app).patch(`/api/users/${created.body.user.id}`).set('Cookie', adminCookie).send({ role: 'admin' });
    assert.equal(promoted.body.user.role, 'admin');

    const me = await request(app).get('/api/auth/me').set('Cookie', adminCookie);
    assert.equal((await request(app).delete(`/api/users/${me.body.user.id}`).set('Cookie', adminCookie)).status, 409, 'no self-delete');

    assert.equal((await request(app).delete(`/api/users/${created.body.user.id}`).set('Cookie', adminCookie)).status, 204);
    assert.equal((await request(app).delete('/api/users/999999999').set('Cookie', adminCookie)).status, 404);
    assert.equal((await request(app).delete('/api/users/abc').set('Cookie', adminCookie)).status, 400);
  });
});

describe('concurrent requests', () => {
  const bodyFor = (n, role) => ({ email: `race${n}-${run}@test.local`, password: 'a-long-password-1', role });

  test('creating the same user several times at once gives one 201 and clean 409s', async () => {
    const results = await Promise.all(
      [1, 2, 3].map(() => request(app).post('/api/users').set('Cookie', adminCookie).send(bodyFor('dup', 'viewer'))),
    );
    assert.deepEqual(results.map((r) => r.status).sort(), [201, 409, 409]);
  });

  test('demoting every admin at once always leaves one', async () => {
    // Keep the demo's real admins out of it: the guard counts ALL admins, so park them as viewers
    const { rows: parked } = await appQuery("UPDATE users SET role = 'viewer' WHERE role = 'admin' AND email NOT LIKE $1 RETURNING id", [`%-${run}@test.local`]);
    try {
      for (const n of ['a', 'b']) await request(app).post('/api/users').set('Cookie', adminCookie).send(bodyFor(n, 'admin'));
      const { rows: admins } = await appQuery("SELECT id FROM users WHERE role = 'admin'");
      assert.ok(admins.length >= 3);
      const statuses = await Promise.all(
        admins.map(({ id }) => request(app).patch(`/api/users/${id}`).set('Cookie', adminCookie).send({ role: 'viewer' }).then((r) => r.status)),
      );
      const { rows } = await appQuery("SELECT count(*)::int AS n FROM users WHERE role = 'admin'");
      assert.ok(rows[0].n >= 1, `no admin left (statuses ${statuses})`);
      assert.ok(statuses.some((s) => s !== 200));
    } finally {
      await appQuery("UPDATE users SET role = 'admin' WHERE id = ANY($1) OR email = $2", [parked.map((p) => p.id), ADMIN.email]);
    }
  });
});

describe('CSRF and input hardening', () => {
  test('writes from a foreign Origin are rejected', async () => {
    const res = await request(app)
      .post('/api/alerts/rules')
      .set('Cookie', adminCookie)
      .set('Origin', 'https://evil.example')
      .send({ name: `it-${run} csrf`, metric: 'tps', operator: '>', threshold: 1, durationSeconds: 0, severity: 'warning' });
    assert.equal(res.status, 403);
  });

  test('writes from the UI origin are allowed', async () => {
    const res = await request(app).post('/api/auth/logout').set('Origin', ORIGIN);
    assert.equal(res.status, 204);
  });

  test('oversized and malformed bodies are rejected cleanly', async () => {
    const big = await request(app).post('/api/auth/login').set('Content-Type', 'application/json').send(`{"email":"${'a'.repeat(20_000)}"}`);
    assert.equal(big.status, 413);
    const bad = await request(app).post('/api/auth/login').set('Content-Type', 'application/json').send('{not json');
    assert.equal(bad.status, 400);
  });

  test('query sort is whitelisted and search is a bind parameter', async () => {
    const sort = await request(app).get('/api/queries?sort=total_exec_time;DROP TABLE users').set('Cookie', viewerCookie);
    assert.equal(sort.status, 400);
    const search = await request(app).get(`/api/queries?search=${encodeURIComponent("'; DROP TABLE users; --")}`).set('Cookie', viewerCookie);
    assert.equal(search.status, 200);
    assert.equal(search.body.queries.length, 0);
  });

  test('repeated query parameters are rejected instead of coerced', async () => {
    for (const qs of ['sort=calls&sort=total_time', 'limit=1&limit=2', 'search=a&search=b']) {
      const res = await request(app).get(`/api/queries?${qs}`).set('Cookie', viewerCookie);
      assert.equal(res.status, 400, qs);
    }
    assert.equal((await request(app).get('/api/queries?limit=5abc').set('Cookie', viewerCookie)).status, 400);
    assert.equal((await request(app).get('/api/metrics/history?range=1h&range=6h').set('Cookie', viewerCookie)).status, 400);
  });

  test('alert rule validation rejects unknown metrics', async () => {
    const res = await request(app)
      .post('/api/alerts/rules')
      .set('Cookie', adminCookie)
      .send({ name: `it-${run} bad`, metric: 'pg_shadow', operator: '>', threshold: 1, durationSeconds: 0, severity: 'warning' });
    assert.equal(res.status, 400);
  });
});

describe('monitoring endpoints', () => {
  test('queries returns stats with % of total', async () => {
    const res = await request(app).get('/api/queries?limit=5').set('Cookie', viewerCookie);
    assert.equal(res.status, 200);
    assert.ok(Array.isArray(res.body.queries));
    for (const q of res.body.queries) assert.equal(typeof q.percentOfTotal, 'number');
  });

  test('analyze sends the recorded SQL to PlanWise, never SQL from the client', async () => {
    const list = await request(app).get('/api/queries?limit=1').set('Cookie', viewerCookie);
    const { queryId, query } = list.body.queries[0];
    const detail = await request(app).get(`/api/queries/${queryId}`).set('Cookie', viewerCookie);
    assert.equal(detail.body.planwiseEnabled, true);

    const res = await request(app)
      .post(`/api/queries/${queryId}/analyze`)
      .set('Cookie', viewerCookie)
      .send({ sql: 'SELECT evil()' });

    assert.equal(res.status, 200);
    assert.deepEqual(res.body.findings, []);
    assert.deepEqual(planwiseCalls.at(-1), {
      url: '/api/v1/explain',
      auth: 'Bearer pw_integration',
      body: { sql: query, analyze: false },
    });
  });

  test('analyze requires a session, the right origin and a valid id', async () => {
    const before = planwiseCalls.length;
    const post = (id) => request(app).post(`/api/queries/${id}/analyze`);
    assert.equal((await post('1')).status, 401);
    assert.equal((await post('1').set('Cookie', viewerCookie).set('Origin', 'https://evil.example')).status, 403);
    assert.equal((await post('abc').set('Cookie', viewerCookie)).status, 400);
    assert.equal((await post('1').set('Cookie', viewerCookie)).status, 404);
    assert.equal(planwiseCalls.length, before);
  });

  test('activity returns sessions with blocking info', async () => {
    const res = await request(app).get('/api/activity').set('Cookie', viewerCookie);
    assert.equal(res.status, 200);
    assert.ok(Array.isArray(res.body.sessions));
    assert.equal(typeof res.body.summary.blocked, 'number');
  });

  test('tables returns tables, indexes and findings', async () => {
    const res = await request(app).get('/api/tables').set('Cookie', viewerCookie);
    assert.equal(res.status, 200);
    assert.ok(Array.isArray(res.body.tables));
    assert.ok(Array.isArray(res.body.findings));
  });

  test('history validates its range', async () => {
    assert.equal((await request(app).get('/api/metrics/history?range=6h').set('Cookie', viewerCookie)).status, 200);
    assert.equal((await request(app).get('/api/metrics/history?range=1y').set('Cookie', viewerCookie)).status, 400);
  });

  test('settings never leak passwords or full connection URLs', async () => {
    const res = await request(app).get('/api/settings').set('Cookie', viewerCookie);
    const text = JSON.stringify(res.body);
    assert.doesNotMatch(text, /postgres(ql)?:\/\//);
    assert.doesNotMatch(text, new RegExp(process.env.READER_PASSWORD ?? 'reader_dev_password'));
  });
});

describe('alert rules CRUD', () => {
  test('create, update, disable and delete a rule', async () => {
    const created = await request(app)
      .post('/api/alerts/rules')
      .set('Cookie', adminCookie)
      .send({ name: `it-${run} tps`, metric: 'tps', operator: '>', threshold: 5000, durationSeconds: 30, severity: 'critical' });
    assert.equal(created.status, 201);
    assert.equal(created.body.rule.enabled, true);
    const id = created.body.rule.id;

    const updated = await request(app).patch(`/api/alerts/rules/${id}`).set('Cookie', adminCookie).send({ threshold: 9000, enabled: false });
    assert.equal(updated.body.rule.threshold, 9000);
    assert.equal(updated.body.rule.enabled, false);

    const empty = await request(app).patch(`/api/alerts/rules/${id}`).set('Cookie', adminCookie).send({});
    assert.equal(empty.status, 400);

    assert.equal((await request(app).delete(`/api/alerts/rules/${id}`).set('Cookie', adminCookie)).status, 204);
    assert.equal((await request(app).delete(`/api/alerts/rules/${id}`).set('Cookie', adminCookie)).status, 404);
  });

  test('events can be filtered by status', async () => {
    const res = await request(app).get('/api/alerts/events?status=firing&limit=10').set('Cookie', viewerCookie);
    assert.equal(res.status, 200);
    for (const e of res.body.events) assert.equal(e.status, 'firing');
    assert.equal((await request(app).get('/api/alerts/events?status=bogus').set('Cookie', viewerCookie)).status, 400);
  });
});
