// TPS and cache-hit maths from cumulative counters.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { computeRates, connectionsFromRows } from '../../src/collectors/overview.js';

const reading = (at, xacts, blksHit, blksRead) => ({ at, xacts, blksHit, blksRead });

test('TPS is the transaction delta divided by elapsed seconds', () => {
  const { tps } = computeRates(reading(0, 1_000, 0, 0), reading(2_000, 5_000, 0, 0));
  assert.equal(tps, 2000);
});

test('cache hit ratio uses deltas, not lifetime totals', () => {
  // Lifetime ratio would be ~0.5; the last window was 900 hits / 1000 reads
  const { cacheHitRatio } = computeRates(reading(0, 0, 1_000_000, 1_000_000), reading(2_000, 10, 1_000_900, 1_000_100));
  assert.equal(cacheHitRatio, 0.9);
});

test('no block activity in the window gives null, not NaN', () => {
  const { cacheHitRatio } = computeRates(reading(0, 0, 10, 10), reading(2_000, 5, 10, 10));
  assert.equal(cacheHitRatio, null);
});

test('negative deltas (stats were reset) give null instead of nonsense', () => {
  assert.deepEqual(computeRates(reading(0, 5_000, 100, 100), reading(2_000, 10, 1, 1)), { tps: null, cacheHitRatio: null });
});

test('windows shorter than 250ms are ignored as too noisy', () => {
  assert.deepEqual(computeRates(reading(0, 0, 0, 0), reading(100, 50, 10, 0)), { tps: null, cacheHitRatio: null });
});

test('connections are grouped by state, aborted idle transactions included', () => {
  const rows = [
    { state: 'active', count: 4 },
    { state: 'idle', count: 3 },
    { state: 'idle in transaction', count: 2 },
    { state: 'idle in transaction (aborted)', count: 1 },
    { state: null, count: 1 },
  ];
  assert.deepEqual(connectionsFromRows(rows), { active: 4, idle: 3, idleInTransaction: 3, total: 11 });
});
