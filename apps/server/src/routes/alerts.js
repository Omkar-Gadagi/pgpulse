// Alerts API.
//
//   GET    /api/alerts/metrics        metrics a rule can watch (for the form)
//   GET    /api/alerts/rules
//   POST   /api/alerts/rules          (admin) create
//   PATCH  /api/alerts/rules/:id      (admin) update any field, incl. enabled
//   DELETE /api/alerts/rules/:id      (admin)
//   GET    /api/alerts/events?status=firing|resolved&limit=100
import { Router } from 'express';
import { z } from 'zod';
import { appQuery } from '../db/app.js';
import { ALERT_METRICS, METRIC_KEYS } from '../alerts/metrics.js';
import { listEvents } from '../alerts/evaluator.js';
import { requireRole, validate } from '../lib/middleware.js';

const idParams = z.object({ id: z.string().regex(/^\d{1,18}$/, 'Invalid id') });

const ruleFields = {
  name: z.string().trim().min(1, 'Name is required').max(100),
  metric: z.enum(METRIC_KEYS),
  operator: z.enum(['>', '<']),
  threshold: z.number().finite(),
  durationSeconds: z.number().int().min(0).max(86_400),
  severity: z.enum(['warning', 'critical']),
  enabled: z.boolean(),
};
const createRuleSchema = z.object({ ...ruleFields, enabled: ruleFields.enabled.default(true) });
const updateRuleSchema = z.object(ruleFields).partial().refine((v) => Object.keys(v).length > 0, 'Nothing to update');

const eventsQuery = z.object({
  status: z.enum(['firing', 'resolved']).optional(),
  limit: z.coerce.number().int().min(1).max(500).default(100),
});

function toPublicRule(row) {
  return {
    id: String(row.id),
    name: row.name,
    metric: row.metric,
    operator: row.operator,
    threshold: Number(row.threshold),
    durationSeconds: row.duration_seconds,
    severity: row.severity,
    enabled: row.enabled,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
}

const COLUMN = {
  name: 'name',
  metric: 'metric',
  operator: 'operator',
  threshold: 'threshold',
  durationSeconds: 'duration_seconds',
  severity: 'severity',
  enabled: 'enabled',
};

/**
 * @param {{ onChange: () => void }} deps  called after rules change, so every open
 *   browser refreshes. Deleting a rule also deletes its events; without this the
 *   bell would keep counting an alert that no longer exists.
 */
export function createAlertsRouter({ onChange }) {
  const alertsRouter = Router();

  alertsRouter.get('/alerts/metrics', (_req, res) => {
    res.json({ metrics: Object.entries(ALERT_METRICS).map(([key, m]) => ({ key, ...m })) });
  });

  alertsRouter.get('/alerts/rules', async (_req, res) => {
    const { rows } = await appQuery('SELECT * FROM alert_rules ORDER BY created_at');
    res.json({ rules: rows.map(toPublicRule) });
  });

  alertsRouter.post('/alerts/rules', requireRole('admin'), validate(createRuleSchema), async (req, res) => {
    const r = req.valid.body;
    const { rows } = await appQuery(
      `INSERT INTO alert_rules (name, metric, operator, threshold, duration_seconds, severity, enabled, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING *`,
      [r.name, r.metric, r.operator, r.threshold, r.durationSeconds, r.severity, r.enabled, req.user.id],
    );
    onChange();
    res.status(201).json({ rule: toPublicRule(rows[0]) });
  });

  alertsRouter.patch(
    '/alerts/rules/:id',
    requireRole('admin'),
    validate(idParams, 'params'),
    validate(updateRuleSchema),
    async (req, res) => {
      // Column names come from the fixed COLUMN map, values are bind parameters
      const entries = Object.entries(req.valid.body);
      const sets = entries.map(([key], i) => `${COLUMN[key]} = $${i + 2}`);
      const { rows } = await appQuery(
        `UPDATE alert_rules SET ${sets.join(', ')}, updated_at = now() WHERE id = $1 RETURNING *`,
        [req.valid.params.id, ...entries.map(([, value]) => value)],
      );
      if (!rows[0]) return res.status(404).json({ error: 'Rule not found' });
      onChange();
      res.json({ rule: toPublicRule(rows[0]) });
    },
  );

  alertsRouter.delete('/alerts/rules/:id', requireRole('admin'), validate(idParams, 'params'), async (req, res) => {
    const { rowCount } = await appQuery('DELETE FROM alert_rules WHERE id = $1', [req.valid.params.id]);
    if (!rowCount) return res.status(404).json({ error: 'Rule not found' });
    onChange();
    res.status(204).end();
  });

  alertsRouter.get('/alerts/events', validate(eventsQuery, 'query'), async (req, res) => {
    res.json({ events: await listEvents(req.valid.query) });
  });

  return alertsRouter;
}
