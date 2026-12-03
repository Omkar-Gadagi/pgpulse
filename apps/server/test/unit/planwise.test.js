// PlanWise client: what is sent, and how every kind of answer is translated.
import { test } from 'node:test';
import assert from 'node:assert/strict';

process.env.TARGET_DATABASE_URL ??= 'postgres://u:p@localhost/x';
process.env.APP_DATABASE_URL ??= 'postgres://u:p@localhost/x';
process.env.PLANWISE_URL = 'http://planwise.test/';
process.env.PLANWISE_API_KEY = 'pw_secret';
const { analyzeWithPlanWise } = await import('../../src/lib/planwise.js');

const reply = (status, body) => async () => new Response(JSON.stringify(body), { status });
const finding = {
  rule_id: 'SEQ_SCAN_LARGE',
  severity: 'critical',
  node_id: 2,
  title: 'Large scan',
  message: 'reads 500,000 rows',
  suggestion: 'Add an index',
  sql_suggestion: 'CREATE INDEX ...',
};

test('plans the statement without running it and sends the key in a header', async () => {
  let call;
  const result = await analyzeWithPlanWise('SELECT $1', {
    fetchImpl: async (url, init) => {
      call = { url, init };
      return new Response(JSON.stringify({ summary: { generic_plan: true, total_cost: 12 }, findings: [finding] }));
    },
  });

  assert.equal(call.url, 'http://planwise.test/api/v1/explain');
  assert.equal(call.init.headers.Authorization, 'Bearer pw_secret');
  assert.deepEqual(JSON.parse(call.init.body), { sql: 'SELECT $1', analyze: false });
  assert.equal(call.init.redirect, 'error');
  assert.deepEqual(result, {
    genericPlan: true,
    totalCost: 12,
    totalFindings: 1,
    findings: [
      {
        ruleId: 'SEQ_SCAN_LARGE',
        severity: 'critical',
        title: 'Large scan',
        message: 'reads 500,000 rows',
        suggestion: 'Add an index',
        sqlSuggestion: 'CREATE INDEX ...',
      },
    ],
  });
});

test('returns at most five findings but reports how many there were', async () => {
  const result = await analyzeWithPlanWise('SELECT 1', {
    fetchImpl: reply(200, { summary: {}, findings: Array(8).fill(finding) }),
  });
  assert.equal(result.findings.length, 5);
  assert.equal(result.totalFindings, 8);
});

for (const [name, status, body, expected, message] of [
  ['an UPDATE', 422, { code: 'not_a_select', detail: 'x' }, 422, /only analyzes SELECT/],
  ['unparseable SQL', 422, { code: 'unparseable_sql', detail: 'could not parse' }, 422, /could not parse/],
  ['a wrong key', 401, { code: 'unauthenticated' }, 502, /PLANWISE_API_KEY/],
  ['a rate limit', 429, { code: 'rate_limited' }, 429, /busy/],
  ['a server error', 503, { detail: 'the database is not reachable right now' }, 502, /not available/],
  ['nonsense', 200, { hello: 1 }, 502, /Unexpected answer/],
]) {
  test(`${name} becomes HTTP ${expected}`, async () => {
    await assert.rejects(analyzeWithPlanWise('SELECT 1', { fetchImpl: reply(status, body) }), (err) => {
      assert.equal(err.status, expected);
      assert.match(err.message, message);
      assert.doesNotMatch(err.message, /pw_secret/);
      return true;
    });
  });
}

test('an unreachable PlanWise is a 502 without internal details', async () => {
  const fetchImpl = async () => {
    throw new Error('connect ECONNREFUSED 10.0.0.5:8000');
  };
  await assert.rejects(analyzeWithPlanWise('SELECT 1', { fetchImpl }), (err) => {
    assert.equal(err.status, 502);
    assert.equal(err.message, 'Could not reach PlanWise');
    return true;
  });
});
