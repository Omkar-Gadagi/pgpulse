// Tables & Indexes: sizes, usage and maintenance state of every user table
// and index, plus "findings": problems worth a look, computed here so every
// API consumer gets the same rules.
import { targetQuery } from '../db/target.js';
import { loadSql } from '../sql/index.js';

const SQL = {
  tables: loadSql('tables'),
  indexes: loadSql('indexes'),
  statsReset: loadSql('stats_reset'),
};

// ── Finding thresholds ───────────────────────────────────────
/** A full scan reading at least this many rows on average is "big". */
const SEQ_SCAN_AVG_ROWS = 10_000;
/** …and it has happened at least this often. */
const SEQ_SCAN_MIN_COUNT = 20;
/** Dead rows: at least this many AND this share of the table. */
const DEAD_TUPLES_MIN = 10_000;
const DEAD_RATIO_WARNING = 0.1;
const DEAD_RATIO_CRITICAL = 0.3;
/** Only flag "never analyzed" for tables big enough for plans to matter. */
const NEVER_ANALYZED_MIN_ROWS = 1_000;

const num = (value) => (value === null || value === undefined ? null : Number(value));
const iso = (value) => (value ? new Date(value).toISOString() : null);

/** Most recent of two nullable timestamps (manual vs auto vacuum/analyze). */
function latest(a, b) {
  if (!a) return iso(b);
  if (!b) return iso(a);
  return iso(a > b ? a : b);
}

function toTable(row) {
  const live = num(row.n_live_tup);
  const dead = num(row.n_dead_tup);
  const seqScan = num(row.seq_scan);
  const idxScan = num(row.idx_scan);
  const totalScans = (seqScan ?? 0) + (idxScan ?? 0);
  return {
    relid: String(row.relid),
    schema: row.schema,
    name: row.name,
    totalBytes: num(row.total_bytes),
    tableBytes: num(row.table_bytes),
    indexBytes: num(row.index_bytes),
    liveRows: live,
    deadRows: dead,
    deadRatio: live + dead > 0 ? Math.round((dead / (live + dead)) * 10_000) / 10_000 : 0,
    modifiedSinceAnalyze: num(row.n_mod_since_analyze),
    seqScans: seqScan,
    seqRowsRead: num(row.seq_tup_read),
    idxScans: idxScan,
    /** share of scans that used an index; null when the table was never scanned */
    indexScanRatio: totalScans > 0 ? Math.round(((idxScan ?? 0) / totalScans) * 10_000) / 10_000 : null,
    inserts: num(row.n_tup_ins),
    updates: num(row.n_tup_upd),
    deletes: num(row.n_tup_del),
    hotUpdates: num(row.n_tup_hot_upd),
    lastVacuum: latest(row.last_vacuum, row.last_autovacuum),
    lastAutovacuum: iso(row.last_autovacuum),
    lastAnalyze: latest(row.last_analyze, row.last_autoanalyze),
    vacuumCount: num(row.vacuum_count) + num(row.autovacuum_count),
    indexCount: row.index_count,
  };
}

function toIndex(row) {
  const scans = num(row.idx_scan);
  return {
    indexrelid: String(row.indexrelid),
    relid: String(row.relid),
    schema: row.schema,
    table: row.table_name,
    name: row.name,
    bytes: num(row.bytes),
    scans,
    rowsRead: num(row.idx_tup_read),
    lastScan: iso(row.last_idx_scan),
    isUnique: row.is_unique,
    isPrimary: row.is_primary,
    isValid: row.is_valid,
    definition: row.definition,
    // Unique/primary indexes enforce constraints, so they're never "unused"
    unused: scans === 0 && !row.is_unique && !row.is_primary,
  };
}

const fmt = (n) => Number(n).toLocaleString('en-US');
const qualified = (schema, name) => (schema === 'public' ? name : `${schema}.${name}`);

/** Rules that turn raw stats into actionable findings, most severe first. */
export function computeFindings(tables, indexes) {
  const findings = [];

  for (const ix of indexes.filter((i) => i.unused)) {
    findings.push({
      kind: 'unused_index',
      severity: 'warning',
      table: qualified(ix.schema, ix.table),
      index: qualified(ix.schema, ix.name),
      title: `Unused index ${ix.name}`,
      detail:
        `Never used for a read since stats were reset, but every write to ${ix.table} still updates it. ` +
        'If no query needs it, dropping it frees its disk space and speeds up writes.',
      bytes: ix.bytes,
    });
  }

  for (const t of tables) {
    const name = qualified(t.schema, t.name);
    const seqScans = t.seqScans ?? 0;
    const avgRows = seqScans > 0 ? (t.seqRowsRead ?? 0) / seqScans : 0;
    if (seqScans >= SEQ_SCAN_MIN_COUNT && avgRows >= SEQ_SCAN_AVG_ROWS && seqScans > (t.idxScans ?? 0)) {
      findings.push({
        kind: 'seq_scan_heavy',
        severity: t.indexCount === 0 ? 'critical' : 'warning',
        table: name,
        title: `${t.name} is read by full table scans`,
        detail:
          `${fmt(seqScans)} sequential scans reading ${fmt(Math.round(avgRows))} rows each on average` +
          (t.indexCount === 0 ? ', and the table has no index at all.' : `, versus ${fmt(t.idxScans ?? 0)} index scans.`) +
          ' Check the slow queries on this table: an index on their WHERE / ORDER BY columns may help.',
      });
    }

    if ((t.deadRows ?? 0) >= DEAD_TUPLES_MIN && t.deadRatio >= DEAD_RATIO_WARNING) {
      findings.push({
        kind: 'dead_tuples',
        severity: t.deadRatio >= DEAD_RATIO_CRITICAL ? 'critical' : 'warning',
        table: name,
        title: `${t.name} has many dead rows`,
        detail:
          `${Math.round(t.deadRatio * 100)}% of its rows are dead (${fmt(t.deadRows)} old row versions left by UPDATE/DELETE). ` +
          'They bloat the table and slow scans until VACUUM reclaims them' +
          (t.lastVacuum ? '.' : ', and it has never been vacuumed.'),
      });
    }

    if (!t.lastAnalyze && (t.liveRows ?? 0) >= NEVER_ANALYZED_MIN_ROWS) {
      findings.push({
        kind: 'never_analyzed',
        severity: 'info',
        table: name,
        title: `${t.name} has never been analyzed`,
        detail: 'Without statistics the planner guesses row counts, which can lead to poor query plans. Run ANALYZE.',
      });
    }
  }

  const rank = { critical: 0, warning: 1, info: 2 };
  return findings.sort((a, b) => rank[a.severity] - rank[b.severity]);
}

export async function readTables() {
  const [tablesRes, indexesRes, resetRes] = await Promise.all([
    targetQuery(SQL.tables),
    targetQuery(SQL.indexes),
    targetQuery(SQL.statsReset),
  ]);

  const tables = tablesRes.rows.map(toTable);
  const indexes = indexesRes.rows.map(toIndex);

  return {
    ts: new Date().toISOString(),
    statsReset: iso(resetRes.rows[0]?.stats_reset),
    summary: {
      tables: tables.length,
      indexes: indexes.length,
      totalBytes: tables.reduce((sum, t) => sum + t.totalBytes, 0),
      indexBytes: tables.reduce((sum, t) => sum + t.indexBytes, 0),
      deadRows: tables.reduce((sum, t) => sum + (t.deadRows ?? 0), 0),
      unusedIndexes: indexes.filter((i) => i.unused).length,
      unusedIndexBytes: indexes.filter((i) => i.unused).reduce((sum, i) => sum + i.bytes, 0),
    },
    findings: computeFindings(tables, indexes),
    tables,
    indexes,
  };
}
