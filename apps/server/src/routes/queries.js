// GET /api/queries?sort=total_time&limit=50&search=orders
// GET /api/queries/:queryId
// POST /api/queries/:queryId/analyze   (only with PLANWISE_URL)
// Input is validated here; queries.js only ever receives safe values.
import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { config } from '../config.js';
import {
  SORTS,
  DEFAULT_SORT,
  DEFAULT_LIMIT,
  MAX_LIMIT,
  listQueries,
  getQuery,
} from '../collectors/queries.js';
import { describeError } from '../lib/errors.js';
import { PlanWiseError, analyzeWithPlanWise } from '../lib/planwise.js';

const MAX_SEARCH_LENGTH = 200;
// pg_stat_statements queryid is a signed 64-bit integer
const QUERY_ID_PATTERN = /^-?\d{1,20}$/;

const BIGINT_MIN = -(2n ** 63n);
const BIGINT_MAX = 2n ** 63n - 1n;
const fitsInBigint = (text) => {
  const value = BigInt(text);
  return value >= BIGINT_MIN && value <= BIGINT_MAX;
};

export const queriesRouter = Router();

function unavailable(res, err) {
  // Most likely causes: target down, or pg_stat_statements not installed.
  res.status(503).json({ error: 'Could not read pg_stat_statements', detail: describeError(err) });
}

// ?a=1&a=2 arrives as an array; only plain strings are accepted
const oneValue = (value) => (value === undefined || typeof value === 'string' ? value : null);

queriesRouter.get('/queries', async (req, res) => {
  const [sortParam, limitParam, searchParam] = ['sort', 'limit', 'search'].map((k) => oneValue(req.query[k]));
  if (sortParam === null || limitParam === null || searchParam === null) {
    return res.status(400).json({ error: 'Each query parameter may appear only once' });
  }
  const sort = sortParam ?? DEFAULT_SORT;
  if (!Object.hasOwn(SORTS, sort)) {
    return res
      .status(400)
      .json({ error: `Invalid sort "${sort}"`, allowed: Object.keys(SORTS) });
  }

  let limit = DEFAULT_LIMIT;
  if (limitParam !== undefined) {
    limit = /^-?\d{1,9}$/.test(limitParam) ? Number(limitParam) : Number.NaN;
    if (Number.isNaN(limit)) {
      return res.status(400).json({ error: 'limit must be an integer' });
    }
    limit = Math.min(Math.max(limit, 1), MAX_LIMIT);
  }

  const rawSearch = searchParam?.trim() ?? '';
  if (rawSearch.length > MAX_SEARCH_LENGTH) {
    return res.status(400).json({ error: `search must be at most ${MAX_SEARCH_LENGTH} characters` });
  }
  const search = rawSearch || null;

  try {
    const result = await listQueries({ sort, limit, search });
    res.json({ sort, limit, search, ...result });
  } catch (err) {
    unavailable(res, err);
  }
});

queriesRouter.get('/queries/:queryId', async (req, res) => {
  const { queryId } = req.params;
  if (!QUERY_ID_PATTERN.test(queryId) || !fitsInBigint(queryId)) {
    return res.status(400).json({ error: 'queryId must be a 64-bit integer' });
  }

  try {
    const query = await getQuery(queryId);
    if (!query) return res.status(404).json({ error: 'Query not found' });
    // The UI shows the PlanWise panel only where it is configured
    res.json({ ...query, planwiseEnabled: Boolean(config.planwiseUrl) });
  } catch (err) {
    unavailable(res, err);
  }
});

// The client sends only a query id. The SQL always comes from pg_stat_statements, so this
// cannot be used to send arbitrary SQL to PlanWise with pgPulse's key.
const analyzeLimit = rateLimit({
  windowMs: 60_000,
  limit: 20,
  keyGenerator: (req) => `user:${req.user.id}`, // requireAuth has already run
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { error: 'Too many analyses, try again in a minute' },
});

queriesRouter.post('/queries/:queryId/analyze', analyzeLimit, async (req, res) => {
  if (!config.planwiseUrl) return res.status(404).json({ error: 'PlanWise is not configured' });
  const { queryId } = req.params;
  if (!QUERY_ID_PATTERN.test(queryId) || !fitsInBigint(queryId)) {
    return res.status(400).json({ error: 'queryId must be a 64-bit integer' });
  }

  let query;
  try {
    query = await getQuery(queryId);
  } catch (err) {
    return unavailable(res, err);
  }
  if (!query) return res.status(404).json({ error: 'Query not found' });

  try {
    res.json(await analyzeWithPlanWise(query.query));
  } catch (err) {
    if (!(err instanceof PlanWiseError)) throw err;
    res.status(err.status).json({ error: err.message });
  }
});
