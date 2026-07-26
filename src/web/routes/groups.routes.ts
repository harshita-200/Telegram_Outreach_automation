import { Router } from 'express';
import { z } from 'zod';
import type { AppContext } from '../../context.js';

export function groupsRouter(ctx: AppContext): Router {
  const r = Router();

  r.get('/groups', (_req, res) => {
    const groups = ctx.repos.groups.all().map((g) => ({
      ...g,
      stored_members: ctx.repos.groups.memberCount(g.id),
    }));
    res.json({ groups });
  });

  const scrapeSchema = z.object({
    identifier: z.string().min(1, 'Provide a @username, t.me link or numeric id'),
    restart: z.boolean().optional(),
  });

  // Returns straight away rather than holding the request open for what may be
  // a twenty-minute walk; progress is readable from /api/scrape-jobs.
  r.post('/groups/scrape', (req, res) => {
    const parsed = scrapeSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid request' });
    }

    const result = ctx.runner.startScrape(parsed.data);
    if (!result.started) return res.status(409).json({ error: result.reason });

    res.status(202).json({ status: 'started', identifier: parsed.data.identifier });
  });

  r.get('/scrape-jobs', (_req, res) => {
    const jobs = ctx.repos.scrapeJobs.all(50).map((j) => {
      const group = ctx.repos.groups.byId(j.group_id);
      return { ...j, group_title: group?.title ?? null, group_username: group?.username ?? null };
    });
    res.json({ jobs });
  });

  r.get('/members', (req, res) => {
    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.min(200, Number(req.query.limit) || 50);

    const { rows, total } = ctx.repos.members.search({
      groupId: req.query.groupId ? Number(req.query.groupId) : undefined,
      q: typeof req.query.q === 'string' && req.query.q ? req.query.q : undefined,
      limit,
      offset: (page - 1) * limit,
    });

    res.json({ members: rows, total, page, limit });
  });

  return r;
}
