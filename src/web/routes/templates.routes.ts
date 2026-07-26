import { Router } from 'express';
import { z } from 'zod';
import type { AppContext } from '../../context.js';
import {
  renderTemplate,
  validateTemplate,
  SUPPORTED_VARIABLES,
} from '../../services/template.service.js';

export function templatesRouter(ctx: AppContext): Router {
  const r = Router();

  const bodySchema = z.object({
    name: z.string().min(1),
    body: z.string().min(1),
  });

  r.get('/templates', (_req, res) => {
    res.json({ templates: ctx.repos.templates.all(), variables: SUPPORTED_VARIABLES });
  });

  r.post('/templates', (req, res) => {
    const parsed = bodySchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid request' });
    }

    // Rejected here rather than at send time: a bad placeholder should be a
    // form error, not four thousand malformed messages.
    const check = validateTemplate(parsed.data.body);
    if (!check.valid) return res.status(400).json({ error: check.errors.join(' ') });

    res.status(201).json({ template: ctx.repos.templates.create(parsed.data.name, parsed.data.body) });
  });

  r.put('/templates/:id', (req, res) => {
    const parsed = bodySchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid request' });
    }
    const check = validateTemplate(parsed.data.body);
    if (!check.valid) return res.status(400).json({ error: check.errors.join(' ') });

    ctx.repos.templates.update(Number(req.params.id), parsed.data.name, parsed.data.body);
    res.json({ template: ctx.repos.templates.byId(Number(req.params.id)) });
  });

  r.delete('/templates/:id', (req, res) => {
    ctx.repos.templates.remove(Number(req.params.id));
    res.status(204).end();
  });

  /** Uses the same render function as the sender, so the preview is exact. */
  r.post('/templates/preview', (req, res) => {
    const schema = z.object({
      body: z.string(),
      first_name: z.string().optional(),
      last_name: z.string().optional(),
      username: z.string().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Invalid request' });

    const { body, ...vars } = parsed.data;
    res.json({
      preview: renderTemplate(body, vars),
      validation: validateTemplate(body),
    });
  });

  return r;
}
