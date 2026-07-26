import type { DB } from '../index.js';
import { createGroupsRepo } from './groups.repo.js';
import { createMembersRepo } from './members.repo.js';
import { createTemplatesRepo } from './templates.repo.js';
import { createScrapeJobsRepo } from './scrapeJobs.repo.js';
import { createCampaignsRepo } from './campaigns.repo.js';
import { createMessageLogsRepo } from './messageLogs.repo.js';
import { createSystemLogsRepo } from './systemLogs.repo.js';

/**
 * Bundles every repository over one connection. Services take a `Repos` rather
 * than reaching for a global, which is what lets tests hand them an in-memory
 * database.
 */
export function createRepos(db: DB) {
  return {
    db,
    groups: createGroupsRepo(db),
    members: createMembersRepo(db),
    templates: createTemplatesRepo(db),
    scrapeJobs: createScrapeJobsRepo(db),
    campaigns: createCampaignsRepo(db),
    messageLogs: createMessageLogsRepo(db),
    systemLogs: createSystemLogsRepo(db),
  };
}

export type Repos = ReturnType<typeof createRepos>;
