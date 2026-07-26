import type { Repos } from '../db/repositories/index.js';
import type { TelegramPort } from '../telegram/port.js';
import type { ActivityLogger } from '../lib/logger.js';
import { runCampaign } from './sender.service.js';
import { runScrape, type ScrapeOptions } from './scraper.service.js';

/**
 * Tracks what is running inside this process.
 *
 * It exists to stop two loops working the same campaign at once, not to store
 * progress - progress lives in the database, so losing this Map to a restart
 * costs nothing.
 */
export class Runner {
  private campaigns = new Map<number, { promise: Promise<unknown>; cancel: () => void }>();
  private scrapes = new Map<string, Promise<unknown>>();

  constructor(
    private readonly repos: Repos,
    private readonly tg: TelegramPort,
    private readonly log: ActivityLogger,
  ) {}

  isCampaignRunning(campaignId: number): boolean {
    return this.campaigns.has(campaignId);
  }

  runningCampaignIds(): number[] {
    return [...this.campaigns.keys()];
  }

  /** Returns immediately; the loop continues in the background. */
  startCampaign(campaignId: number): { started: boolean; reason?: string } {
    if (this.campaigns.has(campaignId)) {
      return { started: false, reason: 'This campaign is already running.' };
    }

    const campaign = this.repos.campaigns.byId(campaignId);
    if (!campaign) return { started: false, reason: 'Campaign not found.' };
    if (campaign.status === 'completed') {
      return { started: false, reason: 'This campaign has already completed.' };
    }

    let cancelled = false;
    const promise = runCampaign(
      this.repos,
      this.tg,
      this.log,
      campaignId,
      { isCancelled: () => cancelled },
    )
      .catch((err) => {
        this.log.error('runner.campaign_error', `Campaign ${campaignId} ended with an error: ${err}`, {
          campaignId,
        });
      })
      .finally(() => {
        this.campaigns.delete(campaignId);
      });

    this.campaigns.set(campaignId, { promise, cancel: () => (cancelled = true) });
    return { started: true };
  }

  /**
   * The status flips in the database first so the loop notices even if another
   * process is running it; the in-process flag then short-circuits any pacing
   * sleep already under way.
   */
  pauseCampaign(campaignId: number): void {
    this.repos.campaigns.setStatus(campaignId, 'paused', 'Paused from the dashboard');
    this.campaigns.get(campaignId)?.cancel();
  }

  startScrape(opts: ScrapeOptions): { started: boolean; reason?: string } {
    const key = opts.identifier.toLowerCase();
    if (this.scrapes.has(key)) {
      return { started: false, reason: 'A scrape for this group is already running.' };
    }

    const promise = runScrape(this.repos, this.tg, this.log, opts)
      .catch((err) => {
        this.log.error('runner.scrape_error', `Scrape of ${opts.identifier} failed: ${err}`);
      })
      .finally(() => {
        this.scrapes.delete(key);
      });

    this.scrapes.set(key, promise);
    return { started: true };
  }

  isScrapeRunning(identifier: string): boolean {
    return this.scrapes.has(identifier.toLowerCase());
  }

  /** On boot, a campaign left in 'running' is one nobody stopped on purpose. */
  resumeInterrupted(): number[] {
    const resumed: number[] = [];
    for (const campaign of this.repos.campaigns.running()) {
      const { started } = this.startCampaign(campaign.id);
      if (started) {
        resumed.push(campaign.id);
        this.log.info(
          'runner.resumed',
          `Resuming campaign "${campaign.name}" interrupted by a previous shutdown`,
          { campaignId: campaign.id },
        );
      }
    }
    return resumed;
  }

  async shutdown(): Promise<void> {
    for (const entry of this.campaigns.values()) entry.cancel();
    await Promise.allSettled([
      ...[...this.campaigns.values()].map((e) => e.promise),
      ...this.scrapes.values(),
    ]);
  }
}
