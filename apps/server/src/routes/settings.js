// GET /api/settings — read-only view of how this pgPulse instance is configured
// (what it monitors, how often it collects). Never returns passwords or full URLs.
import { readFileSync } from 'node:fs';
import { Router } from 'express';
import { config, databaseHost, databaseName } from '../config.js';

const pkg = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8'));

function urlUser(url) {
  try {
    return decodeURIComponent(new URL(url).username) || null;
  } catch {
    return null;
  }
}

export const settingsRouter = Router();

settingsRouter.get('/settings', (_req, res) => {
  res.json({
    version: pkg.version,
    target: {
      database: databaseName(config.targetDatabaseUrl),
      host: databaseHost(config.targetDatabaseUrl),
      user: urlUser(config.targetDatabaseUrl),
      statementTimeoutMs: config.targetStatementTimeoutMs,
      poolMax: config.targetPoolMax,
    },
    intervals: {
      collectMs: config.collectIntervalMs,
      sampleMs: config.sampleIntervalMs,
      alertMs: config.alertIntervalMs,
    },
    auth: {
      sessionTtlHours: config.sessionTtlHours,
      cookieSecure: config.cookieSecure,
    },
  });
});
