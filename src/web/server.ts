import express, { type Express, type NextFunction, type Request, type Response } from 'express';
import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { AppContext } from '../context.js';
import { groupsRouter } from './routes/groups.routes.js';
import { templatesRouter } from './routes/templates.routes.js';
import { campaignsRouter } from './routes/campaigns.routes.js';
import { dashboardRouter } from './routes/dashboard.routes.js';
import { baseLogger } from '../lib/logger.js';

const here = dirname(fileURLToPath(import.meta.url));

export function createServer(ctx: AppContext): Express {
  const app = express();
  app.use(express.json());

  app.use('/api', dashboardRouter(ctx));
  app.use('/api', groupsRouter(ctx));
  app.use('/api', templatesRouter(ctx));
  app.use('/api', campaignsRouter(ctx));

  // The built React app. This is the only way the dashboard is served, so
  // development and production hit the same code path and the same origin.
  const clientDist = resolve(here, '../../client/dist');
  if (existsSync(clientDist)) {
    app.use(express.static(clientDist));
    // Everything that is not /api falls through to index.html so SPA deep
    // links survive a page refresh.
    app.get(/^(?!\/api).*/, (_req, res) => {
      res.sendFile(join(clientDist, 'index.html'));
    });
  } else {
    app.get('/', (_req, res) => {
      res.status(200).send(
        `<pre>API is running, but the dashboard has not been built yet.

Build it once:
  npm --prefix client run build

Then reload this page. To rebuild automatically while editing the UI:
  npm run client:watch
</pre>`,
      );
    });
  }

  app.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
    baseLogger.error({ err }, 'Unhandled error in HTTP layer');
    res.status(500).json({ error: err.message });
  });

  return app;
}
