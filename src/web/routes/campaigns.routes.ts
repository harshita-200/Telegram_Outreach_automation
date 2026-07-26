import { Router } from 'express';
import { z } from 'zod';
import type { AppContext } from '../../context.js';
import { createCampaign, retryFailed } from '../../services/campaign.service.js';
import type { MessageStatus } from '../../db/types.js';

export function campaignsRouter(ctx: AppContext): Router {
  const r = Router();

  r.get('/campaigns', (_req, res) => {
    const campaigns = ctx.repos.campaigns.all().map((c) => ({
      ...c,
      group_title: ctx.repos.groups.byId(c.group_id)?.title ?? null,
      template_name: ctx.repos.templates.byId(c.template_id)?.name ?? null,
      is_running: ctx.runner.isCampaignRunning(c.id),
    }));
    res.json({ campaigns });
  });

  r.get('/campaigns/:id', (req, res) => {
    const id = Number(req.params.id);
    const campaign = ctx.repos.campaigns.byId(id);
    if (!campaign) return res.status(404).json({ error: 'Campaign not found' });

    res.json({
      campaign: {
        ...campaign,
        group_title: ctx.repos.groups.byId(campaign.group_id)?.title ?? null,
        template_name: ctx.repos.templates.byId(campaign.template_id)?.name ?? null,
        is_running: ctx.runner.isCampaignRunning(id),
      },
      breakdown: ctx.repos.messageLogs.countByStatus(id),
    });
  });

  const createSchema = z.object({
    name: z.string().min(1),
    groupId: z.number().int().positive(),
    templateId: z.number().int().positive(),
    minDelayMs: z.number().int().nonnegative().optional(),
    maxDelayMs: z.number().int().nonnegative().optional(),
    maxAttempts: z.number().int().positive().max(10).optional(),
    excludePreviouslyContacted: z.boolean().optional(),
  });

  /** Builds the full queue but sends nothing until /start. */
  r.post('/campaigns', (req, res) => {
    const parsed = createSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid request' });
    }

    try {
      const campaign = createCampaign(ctx.repos, ctx.log, parsed.data);
      res.status(201).json({ campaign });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  r.post('/campaigns/:id/start', (req, res) => {
    const result = ctx.runner.startCampaign(Number(req.params.id));
    if (!result.started) return res.status(409).json({ error: result.reason });
    res.status(202).json({ status: 'running' });
  });

  r.post('/campaigns/:id/pause', (req, res) => {
    ctx.runner.pauseCampaign(Number(req.params.id));
    res.json({ status: 'paused' });
  });

  r.post('/campaigns/:id/retry-failed', (req, res) => {
    const id = Number(req.params.id);
    if (!ctx.repos.campaigns.byId(id)) return res.status(404).json({ error: 'Campaign not found' });

    const requeued = retryFailed(ctx.repos, ctx.log, id);
    res.json({ requeued });
  });

  const MESSAGE_STATUSES: MessageStatus[] = [
    'pending',
    'processing',
    'sent',
    'failed',
    'floodwait',
    'privacy_restricted',
    'skipped',
  ];

  r.get('/campaigns/:id/messages', (req, res) => {
    const id = Number(req.params.id);
    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.min(200, Number(req.query.limit) || 50);

    const statusParam = typeof req.query.status === 'string' ? req.query.status : undefined;
    const status = MESSAGE_STATUSES.includes(statusParam as MessageStatus)
      ? (statusParam as MessageStatus)
      : undefined;

    const { rows, total } = ctx.repos.messageLogs.search({
      campaignId: id,
      q: typeof req.query.q === 'string' && req.query.q ? req.query.q : undefined,
      status,
      limit,
      offset: (page - 1) * limit,
    });

    res.json({ messages: rows, total, page, limit });
  });

  return r;
}
