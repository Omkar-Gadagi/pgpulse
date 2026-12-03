import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createLoop } from '../../src/lib/loop.js';
import { createCollector } from '../../src/collectors/overview.js';
import { isConnectionError } from '../../src/lib/errors.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

test('stopping and starting during a slow run leaves exactly one loop', async () => {
  let runs = 0;
  const loop = createLoop(async () => {
    runs += 1;
    await sleep(30);
  }, 20);
  for (let i = 0; i < 6; i++) {
    loop.start();
    await sleep(2);
    loop.stop();
  }
  loop.start();
  await sleep(60); // let the abandoned runs finish
  runs = 0;
  await sleep(500); // one loop: a run every ~50 ms → ~10
  loop.stop();
  assert.ok(runs <= 12, `expected one loop, saw ${runs} runs in 500ms`);
  assert.ok(runs >= 4, `loop should keep running, saw ${runs}`);
});

test('a throwing task does not end the loop', async () => {
  let runs = 0;
  const loop = createLoop(async () => {
    runs += 1;
    if (runs === 1) throw new Error('boom (expected in this test)');
  }, 5);
  loop.start();
  await sleep(60);
  loop.stop();
  assert.ok(runs > 1);
});

test('nothing is published after the collector was stopped', async () => {
  const seen = [];
  const collector = createCollector({
    intervalMs: 10,
    onSnapshot: (s) => seen.push(s),
    onError: () => {},
    read: async () => {
      await sleep(20);
      return { ts: new Date().toISOString() };
    },
  });
  collector.start();
  await sleep(5);
  collector.stop();
  await sleep(50);
  assert.equal(seen.length, 0);
});

test('connection failures are told apart from bad queries', () => {
  assert.equal(isConnectionError(Object.assign(new Error(''), { code: 'ECONNREFUSED' })), true);
  assert.equal(isConnectionError(new AggregateError([Object.assign(new Error('x'), { code: 'ECONNREFUSED' })])), true);
  assert.equal(isConnectionError(new Error('Connection terminated unexpectedly')), true);
  assert.equal(isConnectionError(Object.assign(new Error('duplicate key'), { code: '23505' })), false);
  assert.equal(isConnectionError(null), false);
});
