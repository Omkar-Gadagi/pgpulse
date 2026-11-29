// GET /api/tables — table and index sizes, usage, maintenance state and findings.
import { Router } from 'express';
import { readTables } from '../collectors/tables.js';
import { describeError } from '../lib/errors.js';

export const tablesRouter = Router();

tablesRouter.get('/tables', async (_req, res) => {
  try {
    res.json(await readTables());
  } catch (err) {
    res.status(503).json({ error: 'Could not read table statistics', detail: describeError(err) });
  }
});
