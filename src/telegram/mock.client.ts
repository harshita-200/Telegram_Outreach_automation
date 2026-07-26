import type { RawMember, ResolvedGroup, SendTarget, TelegramPort } from './port.js';

export interface MockBehaviour {
  /** Throw this error on the Nth send (1-indexed). Consumed after firing once. */
  failures?: Map<number, unknown>;
  /** Throw on every send to this user id, every time. */
  permanentFailures?: Map<string, unknown>;
  latencyMs?: number;
}

/**
 * In-memory stand-in for Telegram. Records every send so tests can assert the
 * exact set of people contacted, not just the final counts.
 */
export class MockTelegramClient implements TelegramPort {
  public readonly sent: Array<{ tgUserId: string; text: string }> = [];
  public sendCallCount = 0;
  public connectCount = 0;

  private connected = false;

  constructor(
    private readonly members: RawMember[] = [],
    private readonly group: ResolvedGroup = {
      tgGroupId: '-1001234567890',
      accessHash: '999',
      title: 'Mock Group',
      username: 'mockgroup',
      memberCount: 0,
    },
    private readonly behaviour: MockBehaviour = {},
  ) {}

  async connect(): Promise<void> {
    this.connected = true;
    this.connectCount++;
  }

  async disconnect(): Promise<void> {
    this.connected = false;
  }

  isConnected(): boolean {
    return this.connected;
  }

  async resolveGroup(): Promise<ResolvedGroup> {
    return { ...this.group, memberCount: this.members.length };
  }

  async fetchMembers(_identifier: string, offset: number, limit: number): Promise<RawMember[]> {
    return this.members.slice(offset, offset + limit);
  }

  async sendMessage(target: SendTarget, text: string): Promise<void> {
    this.sendCallCount++;

    if (this.behaviour.latencyMs) {
      await new Promise((r) => setTimeout(r, this.behaviour.latencyMs));
    }

    const permanent = this.behaviour.permanentFailures?.get(target.tgUserId);
    if (permanent) throw permanent;

    const scheduled = this.behaviour.failures?.get(this.sendCallCount);
    if (scheduled) {
      // One-shot, so the retry after a FloodWait is allowed to succeed.
      this.behaviour.failures!.delete(this.sendCallCount);
      throw scheduled;
    }

    this.sent.push({ tgUserId: target.tgUserId, text });
  }

  async whoAmI() {
    return { tgUserId: '1', username: 'mockuser', firstName: 'Mock' };
  }
}

export function makeMembers(n: number, opts: { botEvery?: number } = {}): RawMember[] {
  const names = ['Rohan', 'Priya', 'Arjun', 'Sneha', 'Vikram', 'Ananya', 'Karan', 'Meera'];
  return Array.from({ length: n }, (_, i) => ({
    tgUserId: String(1000 + i),
    accessHash: String(5000 + i),
    username: `user${i}`,
    firstName: names[i % names.length]!,
    lastName: `Test${i}`,
    phone: null,
    isBot: opts.botEvery ? (i + 1) % opts.botEvery === 0 : false,
    isPremium: i % 5 === 0,
  }));
}

/** Builds an error shaped like GramJS's, without importing GramJS. */
export function fakeTelegramError(errorMessage: string, seconds?: number): Error {
  const err = new Error(errorMessage) as Error & { errorMessage: string; seconds?: number };
  err.errorMessage = errorMessage;
  if (seconds !== undefined) err.seconds = seconds;
  return err;
}
