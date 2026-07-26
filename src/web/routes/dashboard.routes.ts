import { Router } from 'express';
import type { AppContext } from '../../context.js';
import type { LogLevel } from '../../db/types.js';

export function dashboardRouter(ctx: AppContext): Router {
  const r = Router();

  r.get('/health', (_req, res) => {
    res.json({ ok: true, uptimeSeconds: Math.round(process.uptime()) });
  });

  r.get('/stats', (_req, res) => {
    const totals = ctx.repos.db
      .prepare<[], { members: number; groups: number; campaigns: number; templates: number }>(
        `SELECT
           (SELECT COUNT(*) FROM members)           AS members,
           (SELECT COUNT(*) FROM groups)            AS groups,
           (SELECT COUNT(*) FROM campaigns)         AS campaigns,
           (SELECT COUNT(*) FROM message_templates) AS templates`,
      )
      .get()!;

    const messages = ctx.repos.db
      .prepare<[], { sent: number; failed: number; pending: number; skipped: number }>(
        `SELECT
           COALESCE(SUM(status = 'sent'), 0)                                  AS sent,
           COALESCE(SUM(status = 'failed'), 0)                                AS failed,
           COALESCE(SUM(status IN ('pending','processing')), 0)               AS pending,
           COALESCE(SUM(status IN ('skipped','privacy_restricted')), 0)       AS skipped
         FROM message_logs`,
      )
      .get()!;

    res.json({
      totals,
      messages,
      activeCampaigns: ctx.runner.runningCampaignIds(),
    });
  });

  r.get('/me', async (_req, res) => {
    try {
      if (!ctx.telegram.isConnected()) await ctx.telegram.connect();
      res.json({ connected: true, account: await ctx.telegram.whoAmI() });
    } catch (err) {
      // Not a failure: usually just means `npm run login` has not run yet.
      res.json({
        connected: false,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  });

  const LEVELS: LogLevel[] = ['INFO', 'SUCCESS', 'WARNING', 'ERROR'];

  r.get('/logs', (req, res) => {
    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.min(500, Number(req.query.limit) || 100);
    const levelParam = typeof req.query.level === 'string' ? req.query.level.toUpperCase() : '';

    const { rows, total } = ctx.repos.systemLogs.search({
      level: LEVELS.includes(levelParam as LogLevel) ? (levelParam as LogLevel) : undefined,
      campaignId: req.query.campaignId ? Number(req.query.campaignId) : undefined,
      q: typeof req.query.q === 'string' && req.query.q ? req.query.q : undefined,
      limit,
      offset: (page - 1) * limit,
    });

    res.json({ logs: rows, total, page, limit });
  });

  return r;
}
