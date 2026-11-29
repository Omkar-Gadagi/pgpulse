// Tables & Indexes findings rules.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { computeFindings } from '../../src/collectors/tables.js';
import { escapeLike, SORTS } from '../../src/collectors/queries.js';

const table = (overrides = {}) => ({
  schema: 'public',
  name: 't',
  liveRows: 1000,
  deadRows: 0,
  deadRatio: 0,
  seqScans: 0,
  seqRowsRead: 0,
  idxScans: 0,
  indexCount: 1,
  lastVacuum: '2026-01-01T00:00:00.000Z',
  lastAnalyze: '2026-01-01T00:00:00.000Z',
  ...overrides,
});

const index = (overrides = {}) => ({ schema: 'public', table: 't', name: 't_idx', bytes: 8192, unused: false, ...overrides });

test('a scan-heavy table with no index is critical', () => {
  const [f] = computeFindings([table({ seqScans: 100, seqRowsRead: 5_000_000, idxScans: null, indexCount: 0 })], []);
  assert.equal(f.kind, 'seq_scan_heavy');
  assert.equal(f.severity, 'critical');
  assert.match(f.detail, /no index at all/);
});

test('a scan-heavy table that has indexes is a warning', () => {
  const [f] = computeFindings([table({ seqScans: 100, seqRowsRead: 5_000_000, idxScans: 3 })], []);
  assert.equal(f.severity, 'warning');
});

test('small or rare scans are not flagged', () => {
  assert.equal(computeFindings([table({ seqScans: 5, seqRowsRead: 5_000_000 })], []).length, 0, 'too few scans');
  assert.equal(computeFindings([table({ seqScans: 500, seqRowsRead: 500 })], []).length, 0, 'tiny scans');
});

test('unused non-unique indexes are flagged with their size', () => {
  const [f] = computeFindings([], [index({ unused: true, bytes: 4096 })]);
  assert.equal(f.kind, 'unused_index');
  assert.equal(f.bytes, 4096);
});

test('dead rows need both a count and a share to matter', () => {
  assert.equal(computeFindings([table({ deadRows: 50_000, deadRatio: 0.4 })], [])[0].severity, 'critical');
  assert.equal(computeFindings([table({ deadRows: 20_000, deadRatio: 0.15 })], [])[0].severity, 'warning');
  assert.equal(computeFindings([table({ deadRows: 500, deadRatio: 0.9 })], []).length, 0, 'tiny table');
});

test('never-analyzed tables are info; findings are sorted by severity', () => {
  const findings = computeFindings(
    [table({ lastAnalyze: null, liveRows: 5000 }), table({ name: 'big', seqScans: 100, seqRowsRead: 5_000_000, indexCount: 0, idxScans: null })],
    [index({ unused: true })],
  );
  assert.deepEqual(findings.map((f) => f.severity), ['critical', 'warning', 'info']);
});

test('LIKE wildcards in search text are escaped', () => {
  assert.equal(escapeLike('50%_off\\'), '50\\%\\_off\\\\');
});

test('the ORDER BY whitelist contains only fixed fragments', () => {
  assert.deepEqual(Object.keys(SORTS).sort(), ['calls', 'mean_time', 'total_time']);
  for (const fragment of Object.values(SORTS)) assert.match(fragment, /^[a-z_]+ DESC$/);
});
