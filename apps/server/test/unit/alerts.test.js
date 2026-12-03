// The alert state machine (pure function, no database).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { evaluateRules, isBreaching, alertMessage } from '../../src/alerts/evaluator.js';
import { formatMetricValue, metricValues } from '../../src/alerts/metrics.js';

const rule = (overrides = {}) => ({
  id: 1,
  name: 'Slow query',
  metric: 'longest_query_seconds',
  operator: '>',
  threshold: '30',
  duration_seconds: 0,
  severity: 'warning',
  enabled: true,
  ...overrides,
});

const run = (rules, values, { open = new Map(), since = new Map(), now = 100_000 } = {}) =>
  evaluateRules(rules, values, open, since, now);

test('isBreaching handles both operators and missing data', () => {
  assert.equal(isBreaching(rule(), 31), true);
  assert.equal(isBreaching(rule(), 30), false);
  assert.equal(isBreaching(rule({ operator: '<', threshold: '0.95' }), 0.9), true);
  assert.equal(isBreaching(rule(), null), null);
});

test('fires immediately when duration is 0', () => {
  const { fire } = run([rule()], { longest_query_seconds: 45 });
  assert.equal(fire.length, 1);
  assert.equal(fire[0].value, 45);
  assert.match(fire[0].message, /Longest running query is 45\.0s \(threshold > 30\.0s\)/);
});

test('waits for the duration before firing, then fires', () => {
  const since = new Map();
  const r = rule({ duration_seconds: 20 });
  assert.equal(run([r], { longest_query_seconds: 45 }, { since, now: 0 }).fire.length, 0, 'pending');
  assert.equal(run([r], { longest_query_seconds: 45 }, { since, now: 10_000 }).fire.length, 0, 'still pending');
  assert.equal(run([r], { longest_query_seconds: 45 }, { since, now: 20_000 }).fire.length, 1, 'held 20s');
});

test('a dip below the threshold restarts the duration clock', () => {
  const since = new Map();
  const r = rule({ duration_seconds: 20 });
  run([r], { longest_query_seconds: 45 }, { since, now: 0 });
  run([r], { longest_query_seconds: 5 }, { since, now: 10_000 });
  assert.equal(run([r], { longest_query_seconds: 45 }, { since, now: 20_000 }).fire.length, 0);
});

test('does not fire twice while an event is already open, but tracks the peak', () => {
  const open = new Map([['1', { id: 9, peak_value: '40' }]]);
  const { fire, update } = run([rule()], { longest_query_seconds: 55 }, { open });
  assert.equal(fire.length, 0);
  assert.deepEqual(update, [{ event: { id: 9, peak_value: '40' }, value: 55 }]);
});

test('a lower value is not a new peak for a ">" rule', () => {
  const open = new Map([['1', { id: 9, peak_value: '60' }]]);
  assert.equal(run([rule()], { longest_query_seconds: 55 }, { open }).update.length, 0);
});

test('resolves an open event once the condition clears', () => {
  const open = new Map([['1', { id: 9, peak_value: '60' }]]);
  const { resolve } = run([rule()], { longest_query_seconds: 2 }, { open });
  assert.equal(resolve.length, 1);
  assert.equal(resolve[0].event.id, 9);
});

test('missing data neither fires nor resolves', () => {
  const open = new Map([['1', { id: 9, peak_value: '60' }]]);
  const result = run([rule()], { longest_query_seconds: null }, { open });
  assert.deepEqual(result, { fire: [], resolve: [], update: [] });
});

test('disabling a rule resolves its open event', () => {
  const open = new Map([['1', { id: 9, peak_value: '60' }]]);
  const { resolve } = run([rule({ enabled: false })], { longest_query_seconds: 99 }, { open });
  assert.equal(resolve[0].reason, 'rule disabled');
});

test('an unreachable database exposes only target_reachable = 0', () => {
  const values = metricValues(null, null);
  assert.equal(values.target_reachable, 0);
  assert.equal(values.tps, null);
  const down = rule({ metric: 'target_reachable', operator: '<', threshold: '1' });
  assert.equal(run([down], values).fire.length, 1);
});

test('metric values are read from the overview snapshot and activity summary', () => {
  const snapshot = {
    connections: { active: 3, idle: 2, idleInTransaction: 1, total: 6 },
    tps: 1500,
    cacheHitRatio: 0.97,
    dbSizeBytes: 1024,
    longestQuerySeconds: 12,
  };
  const values = metricValues(snapshot, { blocked: 2, idleInTransaction: 1, longestTransactionSeconds: 40 });
  assert.equal(values.target_reachable, 1);
  assert.equal(values.blocked_sessions, 2);
  assert.equal(values.cache_hit_ratio, 0.97);
});

test('values are formatted in human units', () => {
  assert.equal(formatMetricValue('cache_hit_ratio', 0.9312), '93.12%');
  assert.equal(formatMetricValue('db_size_bytes', 5 * 1024 * 1024), '5 MB');
  assert.equal(formatMetricValue('target_reachable', 0), 'no');
  assert.match(alertMessage(rule({ metric: 'cache_hit_ratio', operator: '<', threshold: '0.95' }), 0.9), /90\.00%.*< 95\.00%/);
});

test('editing a firing rule closes the old alert and restarts the clock', () => {
  const r = rule({ duration_seconds: 20, updated_at: new Date(50_000) });
  const open = new Map([['1', { id: 9, peak_value: '60', started_at: new Date(10_000) }]]);
  const since = new Map([['1', 10_000]]);
  const { resolve, fire } = run([r], { longest_query_seconds: 99 }, { open, since, now: 60_000 });
  assert.equal(resolve[0].reason, 'rule edited');
  assert.equal(fire.length, 0);
  // next check: still breaching, but the 20s start again from now
  assert.equal(run([r], { longest_query_seconds: 99 }, { since, now: 70_000 }).fire.length, 0);
  assert.equal(run([r], { longest_query_seconds: 99 }, { since, now: 90_000 }).fire.length, 1);
});
