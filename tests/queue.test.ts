import { describe, it, expect, beforeEach } from 'vitest';
import type { Repos } from '../src/db/repositories/index.js';
import { testRepos, seedGroupWithMembers, recordingLogger } from './helpers.js';
import { createCampaign } from '../src/services/campaign.service.js';

/**
 * Duplicate prevention tested at the layer that enforces it. These assertions
 * are about the schema, so they hold even if the sender is wrong.
 */
describe('message_logs as a queue', () => {
  let repos: Repos;
  let campaignId: number;
  let memberIds: number[];

  beforeEach(() => {
    repos = testRepos();
    const seed = seedGroupWithMembers(repos, 5);
    memberIds = seed.memberIds;

    const template = repos.templates.create('Intro', 'Hi {{first_name}}!');
    const campaign = createCampaign(repos, recordingLogger(), {
      name: 'Test run',
      groupId: seed.groupId,
      templateId: template.id,
      minDelayMs: 0,
      maxDelayMs: 0,
    });
    campaignId = campaign.id;
  });

  it('creates exactly one row per member', () => {
    expect(repos.messageLogs.countByStatus(campaignId).pending).toBe(5);
    expect(repos.campaigns.byId(campaignId)!.total_targets).toBe(5);
  });

  it('cannot create a second row for the same person in the same campaign', () => {
    expect(() =>
      repos.db
        .prepare('INSERT INTO message_logs (campaign_id, member_id) VALUES (?, ?)')
        .run(campaignId, memberIds[0]),
    ).toThrow(/UNIQUE/i);
  });

  it('is idempotent when the queue is built twice', () => {
    const created = repos.messageLogs.enqueue(campaignId, memberIds);
    expect(created).toBe(0);
    expect(repos.messageLogs.countByStatus(campaignId).pending).toBe(5);
  });

  it('does not resurrect a sent row when the queue is rebuilt', () => {
    const row = repos.messageLogs.claimNext(campaignId)!;
    repos.messageLogs.markSent(row.id, campaignId, 'Hi Rohan!');

    repos.messageLogs.enqueue(campaignId, memberIds);

    const counts = repos.messageLogs.countByStatus(campaignId);
    expect(counts.sent).toBe(1);
    expect(counts.pending).toBe(4);
  });

  it('allows the same person in a different campaign', () => {
    const group = repos.groups.all()[0]!;
    const template = repos.templates.all()[0]!;
    const second = repos.campaigns.create({
      name: 'Second run',
      groupId: group.id,
      templateId: template.id,
      minDelayMs: 0,
      maxDelayMs: 0,
      maxAttempts: 3,
    });

    expect(() => repos.messageLogs.enqueue(second.id, memberIds)).not.toThrow();
    expect(repos.messageLogs.countByStatus(second.id).pending).toBe(5);
  });
});

describe('claimNext', () => {
  let repos: Repos;
  let campaignId: number;

  beforeEach(() => {
    repos = testRepos();
    const seed = seedGroupWithMembers(repos, 3);
    const template = repos.templates.create('Intro', 'Hi {{first_name}}!');
    campaignId = createCampaign(repos, recordingLogger(), {
      name: 'Test run',
      groupId: seed.groupId,
      templateId: template.id,
      minDelayMs: 0,
      maxDelayMs: 0,
    }).id;
  });

  it('marks the row processing and counts the attempt in one step', () => {
    const row = repos.messageLogs.claimNext(campaignId)!;
    const stored = repos.messageLogs.byId(row.id)!;
    expect(stored.status).toBe('processing');
    expect(stored.attempts).toBe(1);
  });

  it('never hands the same row out twice', () => {
    const first = repos.messageLogs.claimNext(campaignId)!;
    const second = repos.messageLogs.claimNext(campaignId)!;
    expect(second.id).not.toBe(first.id);
  });

  it('returns null once the queue is drained', () => {
    for (let i = 0; i < 3; i++) {
      const row = repos.messageLogs.claimNext(campaignId)!;
      repos.messageLogs.markSent(row.id, campaignId, 'x');
    }
    expect(repos.messageLogs.claimNext(campaignId)).toBeNull();
  });

  it('refunds the attempt on a FloodWait so pacing does not exhaust the retry budget', () => {
    const row = repos.messageLogs.claimNext(campaignId)!;
    expect(row.attempts).toBe(1);

    repos.messageLogs.releaseForFloodWait(row.id, 30);

    const after = repos.messageLogs.byId(row.id)!;
    expect(after.status).toBe('pending');
    expect(after.attempts).toBe(0);
  });

  it('keeps the attempt on an ordinary retry', () => {
    const row = repos.messageLogs.claimNext(campaignId)!;
    repos.messageLogs.releaseForRetry(row.id, 'timeout');

    const after = repos.messageLogs.byId(row.id)!;
    expect(after.status).toBe('pending');
    expect(after.attempts).toBe(1);
  });
});

describe('crash recovery', () => {
  it('re-queues rows abandoned mid-send', () => {
    const repos = testRepos();
    const seed = seedGroupWithMembers(repos, 3);
    const template = repos.templates.create('Intro', 'Hi {{first_name}}!');
    const campaignId = createCampaign(repos, recordingLogger(), {
      name: 'Test run',
      groupId: seed.groupId,
      templateId: template.id,
      minDelayMs: 0,
      maxDelayMs: 0,
    }).id;

    // A process killed between claiming a row and recording an outcome.
    const orphan = repos.messageLogs.claimNext(campaignId)!;
    expect(repos.messageLogs.byId(orphan.id)!.status).toBe('processing');

    const requeued = repos.messageLogs.requeueStale(campaignId);

    expect(requeued).toBe(1);
    expect(repos.messageLogs.byId(orphan.id)!.status).toBe('pending');
    // Not refunded, so a row that reliably crashes the sender still exhausts
    // its budget rather than looping forever.
    expect(repos.messageLogs.byId(orphan.id)!.attempts).toBe(1);
  });
});
