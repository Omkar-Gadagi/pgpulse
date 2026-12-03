// Client for PlanWise (https://github.com/Omkar-Gadagi/PlanWise), which explains WHY a
// query is slow. Optional: without PLANWISE_URL the feature does not exist.
//
// Only the pgPulse server talks to PlanWise. The browser never sees the PlanWise API key.
import { config } from '../config.js';
import { describeError } from './errors.js';

const MAX_FINDINGS = 5;

export class PlanWiseError extends Error {
  /** @param {number} status HTTP status pgPulse should answer with */
  constructor(message, status) {
    super(message);
    this.status = status;
  }
}

/** What PlanWise's answer means for a pgPulse user. */
function toError(status, body) {
  const detail = typeof body?.detail === 'string' ? body.detail : `HTTP ${status}`;
  if (status === 401 || status === 403) {
    // Our key is wrong or lacks the analyst role: an admin problem, not the user's.
    return new PlanWiseError('PlanWise rejected the API key configured in pgPulse (PLANWISE_API_KEY)', 502);
  }
  if (status === 429) return new PlanWiseError('PlanWise is busy, try again in a minute', 429);
  if (status >= 500) return new PlanWiseError(`PlanWise is not available: ${detail}`, 502);
  if (body?.code === 'not_a_select') return new PlanWiseError('PlanWise only analyzes SELECT statements', 422);
  return new PlanWiseError(`PlanWise could not analyze this statement: ${detail}`, 422);
}

/**
 * Plan one statement (never runs it) and return the findings, most severe first.
 * @param {string} sql statement text from pg_stat_statements, usually with $1 placeholders
 */
export async function analyzeWithPlanWise(sql, { fetchImpl = fetch } = {}) {
  let res;
  let body;
  try {
    res = await fetchImpl(`${config.planwiseUrl}/api/v1/explain`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(config.planwiseApiKey ? { Authorization: `Bearer ${config.planwiseApiKey}` } : {}),
      },
      // analyze: false, always. pgPulse must never add load by re-running slow queries.
      body: JSON.stringify({ sql, analyze: false }),
      redirect: 'error', // never send the key to wherever a redirect points
      signal: AbortSignal.timeout(config.planwiseTimeoutMs),
    });
    body = await res.json().catch(() => null);
  } catch (err) {
    console.warn('[planwise] request failed:', describeError(err));
    throw new PlanWiseError('Could not reach PlanWise', 502);
  }
  if (!res.ok) throw toError(res.status, body);
  if (!Array.isArray(body?.findings)) throw new PlanWiseError('Unexpected answer from PlanWise', 502);

  return {
    genericPlan: Boolean(body.summary?.generic_plan),
    totalCost: body.summary?.total_cost ?? null,
    totalFindings: body.findings.length,
    findings: body.findings.slice(0, MAX_FINDINGS).map((f) => ({
      ruleId: String(f.rule_id),
      severity: ['critical', 'warning', 'info'].includes(f.severity) ? f.severity : 'info',
      title: String(f.title),
      message: String(f.message),
      suggestion: String(f.suggestion),
      sqlSuggestion: f.sql_suggestion ? String(f.sql_suggestion) : null,
    })),
  };
}
