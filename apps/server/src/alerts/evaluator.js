// Alert evaluation.
//
// evaluateRules() is a PURE function (no I/O): given the rules, current
// metric values, the open (firing) events and the "breaching since" memory,
// it returns what should happen. That makes the state machine easy to unit
// test. startAlertEngine() wires it to the database and Socket.IO.
//
// Per rule:
//   condition false               → forget breach start; resolve open event
//   condition true, < duration    → remember when it started (pending)
//   condition true, >= duration   → open a "firing" event (once), track peak
//   value unknown (null)          → no change (don't fire or resolve on missing data)
//   rule disabled or edited       → resolve its open event
import { appQuery } from '../db/app.js';
import { readOverview } from '../collectors/overview.js';
import { readActivity } from '../collectors/activity.js';
import { describeError } from '../lib/errors.js';
import { ALERT_METRICS, formatMetricValue, metricValues } from './metrics.js';

const EVENT_RETENTION = '30 days';

export function isBreaching(rule, value) {
  if (value === null || value === undefined || Number.isNaN(value)) return null;
  return rule.operator === '>' ? value > Number(rule.threshold) : value < Number(rule.threshold);
}

export function alertMessage(rule, value) {
  const label = ALERT_METRICS[rule.metric]?.label ?? rule.metric;
  return `${label} is ${formatMetricValue(rule.metric, value)} (threshold ${rule.operator} ${formatMetricValue(rule.metric, Number(rule.threshold))})`;
}

/**
 * @param {object[]} rules            alert_rules rows
 * @param {Record<string, number|null>} values  current metric values
 * @param {Map<string, object>} openEvents  rule_id → firing alert_events row
 * @param {Map<string, number>} breachSince rule_id → ms timestamp (mutated)
 * @param {number} now                ms timestamp
 * @returns {{ fire: object[], resolve: object[], update: object[] }}
 */
export function evaluateRules(rules, values, openEvents, breachSince, now) {
  const fire = [];
  const resolve = [];
  const update = [];

  for (const rule of rules) {
    const id = String(rule.id);
    const open = openEvents.get(id);

    if (!rule.enabled) {
      breachSince.delete(id);
      if (open) resolve.push({ event: open, rule, value: null, reason: 'rule disabled' });
      continue;
    }

    // The rule was edited after this breach/event began: that state belongs to the
    // OLD condition (maybe another metric), so close it and start over.
    const editedAt = rule.updated_at ? new Date(rule.updated_at).getTime() : 0;
    if (breachSince.get(id) < editedAt) breachSince.delete(id);
    if (open && new Date(open.started_at).getTime() < editedAt) {
      resolve.push({ event: open, rule, value: null, reason: 'rule edited' });
      continue;
    }

    const value = values[rule.metric];
    const breaching = isBreaching(rule, value);
    if (breaching === null) continue; // no data: keep current state

    if (!breaching) {
      breachSince.delete(id);
      if (open) resolve.push({ event: open, rule, value });
      continue;
    }

    if (!breachSince.has(id)) breachSince.set(id, now);
    const heldFor = now - breachSince.get(id);

    if (open) {
      const peak = Number(open.peak_value);
      const worse = rule.operator === '>' ? value > peak : value < peak;
      if (worse) update.push({ event: open, value });
    } else if (heldFor >= rule.duration_seconds * 1000) {
      fire.push({ rule, value, message: alertMessage(rule, value) });
    }
  }

  // Open events whose rule no longer exists are cleaned up by ON DELETE CASCADE.
  return { fire, resolve, update };
}

/** Public shape of an alert_events row (joined with its rule name). */
export function toPublicEvent(row) {
  return {
    id: String(row.id),
    ruleId: String(row.rule_id),
    ruleName: row.rule_name ?? null,
    metric: row.metric ?? null,
    status: row.status,
    severity: row.severity,
    value: row.value === null ? null : Number(row.value),
    peakValue: row.peak_value === null ? null : Number(row.peak_value),
    message: row.message,
    startedAt: new Date(row.started_at).toISOString(),
    resolvedAt: row.resolved_at ? new Date(row.resolved_at).toISOString() : null,
  };
}

const EVENT_SELECT = `
  SELECT e.*, r.name AS rule_name, r.metric
  FROM alert_events e JOIN alert_rules r ON r.id = e.rule_id`;

export async function readEvent(id) {
  const { rows } = await appQuery(`${EVENT_SELECT} WHERE e.id = $1`, [id]);
  return rows[0] ? toPublicEvent(rows[0]) : null;
}

export async function listEvents({ status, limit = 100 } = {}) {
  const params = [limit];
  let where = '';
  if (status) {
    params.push(status);
    where = 'WHERE e.status = $2';
  }
  const { rows } = await appQuery(`${EVENT_SELECT} ${where} ORDER BY e.started_at DESC LIMIT $1`, params);
  return rows.map(toPublicEvent);
}

/** Read the current metric values. Missing pieces become null, never an exception. */
async function readCurrentValues(collector) {
  let snapshot = null;
  let activity = null;
  try {
    snapshot = collector?.latestFresh?.() ?? (await readOverview());
    activity = (await readActivity()).summary;
  } catch (err) {
    if (!snapshot) console.warn('[alerts] target unreachable:', describeError(err));
  }
  return metricValues(snapshot, activity);
}

/**
 * Run the evaluator every `intervalMs`, independent of who is watching.
 * @param {{ intervalMs:number, collector?:object, onEvent?:(event:object)=>void }} opts
 */
export function startAlertEngine({ intervalMs, collector, onEvent = () => {} }) {
  const breachSince = new Map();
  let timer = null;
  let stopped = false;
  let ticks = 0;

  async function tick() {
    try {
      const { rows: rules } = await appQuery('SELECT * FROM alert_rules');
      const { rows: firing } = await appQuery("SELECT * FROM alert_events WHERE status = 'firing'");
      const openEvents = new Map(firing.map((e) => [String(e.rule_id), e]));
      const values = await readCurrentValues(collector);
      const { fire, resolve, update } = evaluateRules(rules, values, openEvents, breachSince, Date.now());

      for (const { rule, value, message } of fire) {
        try {
          const { rows } = await appQuery(
            `INSERT INTO alert_events (rule_id, status, severity, value, peak_value, message)
             VALUES ($1, 'firing', $2, $3, $3, $4) RETURNING id`,
            [rule.id, rule.severity, value, message],
          );
          const event = await readEvent(rows[0].id);
          console.log(`[alerts] FIRING ${rule.name}: ${message}`);
          onEvent(event);
        } catch (err) {
          // 23505: another server instance opened it first (unique partial index)
          if (err.code !== '23505') throw err;
        }
      }

      for (const { event, value } of update) {
        await appQuery('UPDATE alert_events SET peak_value = $2 WHERE id = $1', [event.id, value]);
      }

      for (const { event, rule, value, reason } of resolve) {
        await appQuery(
          `UPDATE alert_events SET status = 'resolved', resolved_at = now(), value = COALESCE($2, value)
           WHERE id = $1 AND status = 'firing'`,
          [event.id, value],
        );
        const resolved = await readEvent(event.id);
        console.log(`[alerts] resolved ${rule.name}${reason ? ` (${reason})` : ''}`);
        if (resolved) onEvent(resolved);
      }

      // Housekeeping roughly once an hour
      if (++ticks % Math.max(1, Math.round(3_600_000 / intervalMs)) === 0) {
        await appQuery(`DELETE FROM alert_events WHERE status = 'resolved' AND started_at < now() - interval '${EVENT_RETENTION}'`);
      }
    } catch (err) {
      console.warn('[alerts] evaluation skipped:', describeError(err));
    } finally {
      if (!stopped) timer = setTimeout(tick, intervalMs);
    }
  }

  timer = setTimeout(tick, Math.min(intervalMs, 5000));
  return {
    stop() {
      stopped = true;
      clearTimeout(timer);
    },
  };
}

/** Sensible starting rules for a fresh install (only when no rules exist). */
export async function seedDefaultRules() {
  const { rows } = await appQuery('SELECT count(*)::int AS n FROM alert_rules');
  if (rows[0].n > 0) return false;
  const defaults = [
    ['Monitored database unreachable', 'target_reachable', '<', 1, 30, 'critical'],
    ['Long-running query', 'longest_query_seconds', '>', 30, 0, 'warning'],
    ['Sessions blocked by locks', 'blocked_sessions', '>', 0, 10, 'warning'],
    ['Cache hit ratio low', 'cache_hit_ratio', '<', 0.95, 60, 'warning'],
    ['Transaction open too long', 'longest_transaction_seconds', '>', 300, 0, 'critical'],
  ];
  for (const [name, metric, operator, threshold, duration, severity] of defaults) {
    await appQuery(
      `INSERT INTO alert_rules (name, metric, operator, threshold, duration_seconds, severity)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [name, metric, operator, threshold, duration, severity],
    );
  }
  return true;
}
