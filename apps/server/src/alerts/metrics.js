// The metrics an alert rule can watch, and how to read their current values.
// One registry used by the evaluator, the API (for the rule form) and validation.

export const ALERT_METRICS = Object.freeze({
  target_reachable: { label: 'Database reachable', unit: 'boolean', description: '1 if pgPulse can query the monitored database, 0 if not' },
  cache_hit_ratio: { label: 'Cache hit ratio', unit: 'ratio', description: 'Share of block reads served from memory (0–1)' },
  longest_query_seconds: { label: 'Longest running query', unit: 'seconds', description: 'How long the oldest active query has been running' },
  active_connections: { label: 'Active connections', unit: 'count', description: 'Sessions running a query right now' },
  total_connections: { label: 'Total connections', unit: 'count', description: 'All client connections to the database' },
  tps: { label: 'Transactions per second', unit: 'per_second', description: 'Commits + rollbacks per second' },
  db_size_bytes: { label: 'Database size', unit: 'bytes', description: 'Total on-disk size of the database' },
  blocked_sessions: { label: 'Blocked sessions', unit: 'count', description: "Sessions waiting on another session's lock" },
  idle_in_transaction: { label: 'Idle-in-transaction sessions', unit: 'count', description: 'Open transactions whose client has gone quiet' },
  longest_transaction_seconds: { label: 'Longest open transaction', unit: 'seconds', description: 'Age of the oldest open transaction' },
});

export const METRIC_KEYS = Object.keys(ALERT_METRICS);

/** Human-readable value for alert messages, e.g. 0.9312 ratio → "93.12%". */
export function formatMetricValue(metric, value) {
  if (value === null || value === undefined) return 'n/a';
  switch (ALERT_METRICS[metric]?.unit) {
    case 'ratio':
      return `${(value * 100).toFixed(2)}%`;
    case 'seconds':
      return `${Number(value).toFixed(1)}s`;
    case 'bytes':
      return `${(value / 1024 / 1024).toFixed(0)} MB`;
    case 'per_second':
      return `${Number(value).toFixed(1)}/s`;
    case 'boolean':
      return value >= 1 ? 'yes' : 'no';
    default:
      return String(Math.round(value * 100) / 100);
  }
}

/**
 * Flatten an overview snapshot + activity summary into { metric: value }.
 * Either input can be null (database unreachable); then only target_reachable is known.
 */
export function metricValues(snapshot, activitySummary) {
  if (!snapshot) {
    return Object.fromEntries(METRIC_KEYS.map((k) => [k, k === 'target_reachable' ? 0 : null]));
  }
  return {
    target_reachable: 1,
    cache_hit_ratio: snapshot.cacheHitRatio,
    longest_query_seconds: snapshot.longestQuerySeconds,
    active_connections: snapshot.connections.active,
    total_connections: snapshot.connections.total,
    tps: snapshot.tps,
    db_size_bytes: snapshot.dbSizeBytes,
    blocked_sessions: activitySummary?.blocked ?? null,
    idle_in_transaction: activitySummary?.idleInTransaction ?? null,
    longest_transaction_seconds: activitySummary?.longestTransactionSeconds ?? null,
  };
}
