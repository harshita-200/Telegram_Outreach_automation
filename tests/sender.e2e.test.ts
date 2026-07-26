import { describe, it, expect, beforeEach } from 'vitest';
import type { Repos } from '../src/db/repositories/index.js';
import { testRepos, seedGroupWithMembers, recordingLogger } from './helpers.js';
import { createCampaign } from '../src/services/campaign.service.js';
import { runCampaign } from '../src/services/sender.service.js';
import { MockTelegramClient, fakeTelegramError } from '../src/telegram/mock.client.js';

/**
 * Full messaging runs against the simulated Telegram connection, where failure
 * modes that are rare and unschedulable in production happen on demand.
 */
describe('runCampaign', () => {
  let repos: Repos;
  let log: ReturnType<typeof recordingLogger>;

  const setup = (memberCount: number, maxAttempts = 3) => {
    const seed = seedGroupWithMembers(repos, memberCount);
    const template = repos.templates.create('Intro', 'Hi {{first_name}}, want to chat?');
    const campaign = createCampaign(repos, log, {
      name: 'Founders outreach',
      groupId: seed.groupId,
      templateId: template.id,
      minDelayMs: 0,
      maxDelayMs: 0,
      maxAttempts,
    });
    return { campaignId: campaign.id, memberIds: seed.memberIds };
  };

  beforeEach(() => {
    repos = testRepos();
    log = recordingLogger();
  });

  it('sends one personalised message per member and completes', async () => {
    const { campaignId } = setup(5);
    const tg = new MockTelegramClient();

    const summary = await runCampaign(repos, tg, log, campaignId);

    expect(summary.sent).toBe(5);
    expect(summary.finalStatus).toBe('completed');
    expect(tg.sent).toHaveLength(5);
    expect(tg.sent[0]!.text).toBe('Hi Rohan, want to chat?');
    expect(tg.sent[1]!.text).toBe('Hi Priya, want to chat?');

    const campaign = repos.campaigns.byId(campaignId)!;
    expect(campaign.status).toBe('completed');
    expect(campaign.sent_count).toBe(5);
  });

  it('sends nothing on a second run over a completed campaign', async () => {
    const { campaignId } = setup(5);
    const tg = new MockTelegramClient();

    await runCampaign(repos, tg, log, campaignId);
    expect(tg.sendCallCount).toBe(5);

    repos.campaigns.setStatus(campaignId, 'running'); // force a re-run
    const second = await runCampaign(repos, tg, log, campaignId);

    expect(second.sent).toBe(0);
    expect(tg.sendCallCount).toBe(5);
    expect(new Set(tg.sent.map((s) => s.tgUserId)).size).toBe(5);
  });

  it('resumes exactly where an interrupted run stopped', async () => {
    const { campaignId } = setup(6);

    // First run dies after two sends.
    const crashing = new MockTelegramClient(
      [],
      undefined,
      { failures: new Map([[3, fakeTelegramError('PEER_FLOOD')]]) },
    );
    const first = await runCampaign(repos, crashing, log, campaignId);

    expect(first.sent).toBe(2);
    expect(first.finalStatus).toBe('paused');

    // A fresh process picks it up; the two already-sent rows stay untouched.
    const resumed = new MockTelegramClient();
    repos.campaigns.setStatus(campaignId, 'running');
    const second = await runCampaign(repos, resumed, log, campaignId);

    expect(second.sent).toBe(4);
    expect(second.requeuedOnStart).toBe(0);

    const counts = repos.messageLogs.countByStatus(campaignId);
    expect(counts.sent).toBe(6);
    expect(counts.pending).toBe(0);

    // Six distinct people across both runs - nobody messaged twice.
    const everyone = [...crashing.sent, ...resumed.sent].map((s) => s.tgUserId);
    expect(new Set(everyone).size).toBe(6);
  });

  it('recovers a row abandoned mid-send by the previous process', async () => {
    const { campaignId } = setup(3);

    // Kill the process right after a claim.
    repos.messageLogs.claimNext(campaignId);

    const tg = new MockTelegramClient();
    const summary = await runCampaign(repos, tg, log, campaignId);

    expect(summary.requeuedOnStart).toBe(1);
    expect(summary.sent).toBe(3);
  });

  describe('FloodWait', () => {
    it('waits, then delivers to the same person', async () => {
      const { campaignId } = setup(3);
      // 0 seconds keeps the test fast; the buffer still exercises the sleep.
      const tg = new MockTelegramClient([], undefined, {
        failures: new Map([[2, fakeTelegramError('FLOOD_WAIT_X', 0)]]),
      });

      const summary = await runCampaign(repos, tg, log, campaignId);

      expect(summary.floodWaits).toBe(1);
      expect(summary.sent).toBe(3);
      expect(new Set(tg.sent.map((s) => s.tgUserId)).size).toBe(3);
      expect(log.entries.some((e) => e.event === 'message.floodwait')).toBe(true);
    });

    it('does not spend a retry attempt', async () => {
      const { campaignId, memberIds } = setup(1, 1);
      const tg = new MockTelegramClient(
        [],
        undefined,
        { failures: new Map([[1, fakeTelegramError('FLOOD_WAIT_X', 0)]]) },
      );

      // With max_attempts = 1, a FloodWait that consumed an attempt would mark
      // this member failed instead of delivering to them.
      const summary = await runCampaign(repos, tg, log, campaignId);

      expect(summary.sent).toBe(1);
      expect(summary.failed).toBe(0);
      expect(tg.sent[0]!.tgUserId).toBe(repos.members.byId(memberIds[0]!)!.tg_user_id);
    });
  });

  describe('privacy restrictions', () => {
    it('records a skip, not a failure, and keeps going', async () => {
      const { campaignId } = setup(4);
      const blocked = repos.members.byId(repos.members.targetsForGroup(1)[1]!.id)!;

      const tg = new MockTelegramClient([], undefined, {
        permanentFailures: new Map([
          [blocked.tg_user_id, fakeTelegramError('USER_PRIVACY_RESTRICTED')],
        ]),
      });

      const summary = await runCampaign(repos, tg, log, campaignId);

      expect(summary.sent).toBe(3);
      expect(summary.skipped).toBe(1);
      expect(summary.failed).toBe(0);

      const counts = repos.messageLogs.countByStatus(campaignId);
      expect(counts.privacy_restricted).toBe(1);
      expect(repos.campaigns.byId(campaignId)!.skipped_count).toBe(1);
    });

    it('does not retry a privacy block', async () => {
      const { campaignId } = setup(1);
      const target = repos.members.targetsForGroup(1)[0]!;
      const tg = new MockTelegramClient([], undefined, {
        permanentFailures: new Map([
          [target.tg_user_id, fakeTelegramError('USER_PRIVACY_RESTRICTED')],
        ]),
      });

      await runCampaign(repos, tg, log, campaignId);

      expect(tg.sendCallCount).toBe(1);
    });
  });

  describe('transient failures', () => {
    it('retries up to max_attempts, then marks the row failed', async () => {
      const { campaignId } = setup(1, 3);
      const target = repos.members.targetsForGroup(1)[0]!;

      const tg = new MockTelegramClient([], undefined, {
        permanentFailures: new Map([[target.tg_user_id, new Error('ETIMEDOUT')]]),
      });

      const summary = await runCampaign(repos, tg, log, campaignId);

      expect(tg.sendCallCount).toBe(3);
      expect(summary.failed).toBe(1);
      expect(repos.messageLogs.countByStatus(campaignId).failed).toBe(1);
      expect(repos.campaigns.byId(campaignId)!.failed_count).toBe(1);
    });
  });

  describe('PeerFlood', () => {
    it('pauses the whole campaign instead of burning through the queue', async () => {
      const { campaignId } = setup(10);
      const tg = new MockTelegramClient(
        [],
        undefined,
        { failures: new Map([[3, fakeTelegramError('PEER_FLOOD')]]) },
      );

      const summary = await runCampaign(repos, tg, log, campaignId);

      expect(summary.finalStatus).toBe('paused');
      // Stopped at the third send rather than working through the queue.
      expect(tg.sendCallCount).toBe(3);
      expect(tg.sent).toHaveLength(2);

      const campaign = repos.campaigns.byId(campaignId)!;
      expect(campaign.status).toBe('paused');
      expect(campaign.paused_reason).toMatch(/PEER_FLOOD/);

      // The interrupted recipient stays claimable rather than being lost.
      expect(repos.messageLogs.countByStatus(campaignId).pending).toBe(8);
      expect(log.entries.some((e) => e.event === 'campaign.paused')).toBe(true);
    });
  });

  it('stops promptly when cancelled', async () => {
    const { campaignId } = setup(10);
    const tg = new MockTelegramClient();

    let sends = 0;
    const cancelAfterTwo = {
      isCancelled: () => {
        sends = tg.sendCallCount;
        return sends >= 2;
      },
    };

    const summary = await runCampaign(repos, tg, log, campaignId, cancelAfterTwo);

    expect(summary.sent).toBe(2);
    expect(repos.messageLogs.countByStatus(campaignId).sent).toBe(2);
  });

  it('excludes bots from the queue', async () => {
    const seed = seedGroupWithMembers(repos, 10, { botEvery: 5 }); // 2 bots
    const template = repos.templates.create('Intro', 'Hi {{first_name}}!');
    const campaign = createCampaign(repos, log, {
      name: 'No bots',
      groupId: seed.groupId,
      templateId: template.id,
      minDelayMs: 0,
      maxDelayMs: 0,
    });

    expect(campaign.total_targets).toBe(8);

    const tg = new MockTelegramClient();
    const summary = await runCampaign(repos, tg, log, campaign.id);
    expect(summary.sent).toBe(8);
  });
});
