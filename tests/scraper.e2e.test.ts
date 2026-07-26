import { describe, it, expect, beforeEach } from 'vitest';
import type { Repos } from '../src/db/repositories/index.js';
import { testRepos, recordingLogger } from './helpers.js';
import { runScrape } from '../src/services/scraper.service.js';
import { MockTelegramClient, makeMembers, fakeTelegramError } from '../src/telegram/mock.client.js';

describe('runScrape', () => {
  let repos: Repos;
  let log: ReturnType<typeof recordingLogger>;

  beforeEach(() => {
    repos = testRepos();
    log = recordingLogger();
  });

  it('walks every page and saves the members', async () => {
    const tg = new MockTelegramClient(makeMembers(450));

    const result = await runScrape(repos, tg, log, {
      identifier: '@startupfounders',
      pageSize: 200,
    });

    expect(result.totalFetched).toBe(450);
    expect(result.newMembers).toBe(450);
    expect(repos.members.countAll()).toBe(450);
    expect(repos.groups.memberCount(result.groupId)).toBe(450);
  });

  it('checkpoints after every page, not once at the end', async () => {
    const tg = new MockTelegramClient(makeMembers(450));

    const result = await runScrape(repos, tg, log, {
      identifier: '@startupfounders',
      pageSize: 200,
    });

    const job = repos.scrapeJobs.byId(result.jobId)!;
    expect(job.status).toBe('completed');
    expect(job.last_offset).toBe(450);
    expect(job.total_fetched).toBe(450);

    // One log line per page proves the checkpoint ran three times, not once.
    expect(log.entries.filter((e) => e.event === 'scrape.page')).toHaveLength(3);
  });

  it('resumes from the stored checkpoint instead of starting over', async () => {
    const tg = new MockTelegramClient(makeMembers(450));

    // Stand in for a run killed after its second page.
    const group = repos.groups.upsert({ tgGroupId: '-1001234567890', title: 'Startup Founders' });
    const job = repos.scrapeJobs.create(group.id);
    repos.scrapeJobs.start(job.id);
    repos.scrapeJobs.checkpoint(job.id, 400, 400, 400);

    const result = await runScrape(repos, tg, log, {
      identifier: '@startupfounders',
      pageSize: 200,
    });

    expect(result.jobId).toBe(job.id); // reused the interrupted job
    expect(result.resumedFromOffset).toBe(400);
    expect(result.totalFetched).toBe(50); // only the remaining page was fetched
    expect(repos.members.countAll()).toBe(50);
  });

  it('re-walks from zero when restart is requested', async () => {
    const tg = new MockTelegramClient(makeMembers(250));

    const group = repos.groups.upsert({ tgGroupId: '-1001234567890', title: 'Startup Founders' });
    const job = repos.scrapeJobs.create(group.id);
    repos.scrapeJobs.checkpoint(job.id, 200, 200, 200);

    const result = await runScrape(repos, tg, log, {
      identifier: '@startupfounders',
      pageSize: 200,
      restart: true,
    });

    expect(result.resumedFromOffset).toBe(0);
    expect(result.totalFetched).toBe(250);
  });

  it('stores one row per person across repeated scrapes', async () => {
    const tg = new MockTelegramClient(makeMembers(50));

    await runScrape(repos, tg, log, { identifier: '@startupfounders', pageSize: 200 });
    const first = await repos.members.countAll();

    await runScrape(repos, tg, log, { identifier: '@startupfounders', pageSize: 200, restart: true });

    expect(repos.members.countAll()).toBe(first);
    expect(repos.members.countAll()).toBe(50);
  });

  it('updates a member whose username changed', async () => {
    const members = makeMembers(1);
    const tg = new MockTelegramClient(members);
    await runScrape(repos, tg, log, { identifier: '@startupfounders', pageSize: 200 });

    members[0]!.username = 'renamed_user';
    members[0]!.firstName = 'Rohan Kumar';

    const tg2 = new MockTelegramClient(members);
    await runScrape(repos, tg2, log, { identifier: '@startupfounders', pageSize: 200, restart: true });

    expect(repos.members.countAll()).toBe(1);
    const stored = repos.members.byTgId('1000')!;
    expect(stored.username).toBe('renamed_user');
    expect(stored.first_name).toBe('Rohan Kumar');
  });

  it('links one person to several groups without duplicating them', async () => {
    const shared = makeMembers(10);

    await runScrape(repos, new MockTelegramClient(shared), log, { identifier: '@groupone' });

    const groupTwo = new MockTelegramClient(shared, {
      tgGroupId: '-1009999999999',
      accessHash: '1',
      title: 'Second Group',
      username: 'grouptwo',
      memberCount: 10,
    });
    await runScrape(repos, groupTwo, log, { identifier: '@grouptwo' });

    expect(repos.members.countAll()).toBe(10);
    expect(repos.groups.all()).toHaveLength(2);
    for (const g of repos.groups.all()) {
      expect(repos.groups.memberCount(g.id)).toBe(10);
    }
  });

  it('marks the job failed and keeps the checkpoint when a page errors out', async () => {
    const tg = new MockTelegramClient(makeMembers(400));
    let calls = 0;
    const original = tg.fetchMembers.bind(tg);
    tg.fetchMembers = async (id, offset, limit) => {
      calls++;
      if (calls > 1) throw fakeTelegramError('USER_DEACTIVATED');
      return original(id, offset, limit);
    };

    await expect(
      runScrape(repos, tg, log, { identifier: '@startupfounders', pageSize: 200 }),
    ).rejects.toThrow();

    const job = repos.scrapeJobs.all()[0]!;
    expect(job.status).toBe('failed');
    // The first page is still saved and the checkpoint still points at it.
    expect(job.last_offset).toBe(200);
    expect(repos.members.countAll()).toBe(200);
  });
});
