// GET /api/health — public (used by the Docker health check and the login page).
// "Is the API up, and can it reach the monitored database?"
//
// Always 200 while the API process works; an unreachable target is reported
// in the body. The database name and Postgres version are only included for
// logged-in users, so an anonymous visitor learns nothing about the target.
//
// Response: { ok, targetReachable, postgresVersion?, database?, error? }
import { Router } from 'express';
import { config, databaseName } from '../config.js';
import { targetQuery } from '../db/target.js';
import { loadSql } from '../sql/index.js';
import { describeError } from '../lib/errors.js';

const SERVER_VERSION_SQL = loadSql('server_version');

export const healthRouter = Router();

healthRouter.get('/health', async (req, res) => {
  const authed = Boolean(req.user);
  try {
    const { rows } = await targetQuery(SERVER_VERSION_SQL);
    // "16.11 (Debian 16.11-1.pgdg13+1)" -> "16.11"
    const details = authed
      ? { postgresVersion: String(rows[0].version).split(' ')[0], database: rows[0].database }
      : {};
    res.json({ ok: true, targetReachable: true, ...details });
  } catch (err) {
    res.json({
      ok: true,
      targetReachable: false,
      ...(authed
        ? { postgresVersion: null, database: databaseName(config.targetDatabaseUrl), error: describeError(err) }
        : {}),
    });
  }
});
