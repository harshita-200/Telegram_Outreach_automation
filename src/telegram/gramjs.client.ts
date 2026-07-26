import { TelegramClient, Api } from 'telegram';
import { StringSession } from 'telegram/sessions/index.js';
import bigInt from 'big-integer';
import { env, requireTelegramCredentials } from '../config/env.js';
import type { RawMember, ResolvedGroup, SendTarget, TelegramPort } from './port.js';

/** Telegram ids arrive as BigInteger; we store them as decimal strings. */
const asString = (v: unknown): string | null =>
  v === null || v === undefined ? null : String(v);

export class GramJsTelegramClient implements TelegramPort {
  private client: TelegramClient;
  private connected = false;

  constructor(sessionString: string = env.TELEGRAM_SESSION) {
    const { apiId, apiHash } = requireTelegramCredentials();

    this.client = new TelegramClient(new StringSession(sessionString), apiId, apiHash, {
      connectionRetries: 5,
      baseLogger: undefined,
    });
  }

  /** Exposed so the login CLI can drive the OTP flow on the same instance. */
  get raw(): TelegramClient {
    return this.client;
  }

  async connect(): Promise<void> {
    if (this.connected) return;

    if (!env.TELEGRAM_SESSION) {
      throw new Error(
        'No saved Telegram session. Run `npm run login` once to complete the OTP flow.',
      );
    }

    await this.client.connect();

    // A stored session can be revoked from another device, so fail here with a
    // clear instruction rather than at the first send.
    if (!(await this.client.isUserAuthorized())) {
      throw new Error(
        'The saved Telegram session is no longer valid. Run `npm run login` to re-authenticate.',
      );
    }

    this.connected = true;
  }

  async disconnect(): Promise<void> {
    if (!this.connected) return;
    await this.client.disconnect();
    this.connected = false;
  }

  isConnected(): boolean {
    return this.connected;
  }

  async whoAmI() {
    const me = (await this.client.getMe()) as Api.User;
    return {
      tgUserId: String(me.id),
      username: me.username ?? null,
      firstName: me.firstName ?? null,
    };
  }

  async resolveGroup(identifier: string): Promise<ResolvedGroup> {
    const entity = await this.client.getEntity(normaliseIdentifier(identifier));

    if (!(entity instanceof Api.Channel) && !(entity instanceof Api.Chat)) {
      throw new Error(`"${identifier}" resolves to a user, not a group or channel.`);
    }

    return {
      tgGroupId: String(entity.id),
      accessHash: entity instanceof Api.Channel ? asString(entity.accessHash) : null,
      title: entity.title ?? null,
      username: entity instanceof Api.Channel ? (entity.username ?? null) : null,
      memberCount:
        'participantsCount' in entity && typeof entity.participantsCount === 'number'
          ? entity.participantsCount
          : null,
    };
  }

  /**
   * Telegram stops yielding new rows past roughly 10,000 members on large public
   * channels regardless of offset. That is a server-side limit; the scraper just
   * stops when a page comes back empty.
   */
  async fetchMembers(identifier: string, offset: number, limit: number): Promise<RawMember[]> {
    const entity = await this.client.getEntity(normaliseIdentifier(identifier));

    const participants = await this.client.getParticipants(entity, { offset, limit });

    return participants
      .filter((u): u is Api.User => u instanceof Api.User && !u.deleted)
      .map((u) => ({
        tgUserId: String(u.id),
        accessHash: asString(u.accessHash),
        username: u.username ?? null,
        firstName: u.firstName ?? null,
        lastName: u.lastName ?? null,
        phone: u.phone ?? null,
        isBot: Boolean(u.bot),
        isPremium: Boolean(u.premium),
      }));
  }

  async sendMessage(target: SendTarget, text: string): Promise<void> {
    await this.client.sendMessage(this.toPeer(target), { message: text });
  }

  /**
   * The stored access_hash is what makes this work across restarts: without it a
   * bare user id means nothing to Telegram unless that user happens to be in the
   * current session's entity cache.
   */
  private toPeer(target: SendTarget): Api.InputPeerUser | string {
    if (target.accessHash) {
      return new Api.InputPeerUser({
        userId: bigInt(target.tgUserId),
        accessHash: bigInt(target.accessHash),
      });
    }
    if (target.username) return target.username;
    throw new Error(
      `Cannot resolve user ${target.tgUserId}: no access_hash stored and no username to fall back on.`,
    );
  }
}

/** Accepts @name, https://t.me/name, a bare name, or a numeric id. */
export function normaliseIdentifier(identifier: string): string {
  const trimmed = identifier.trim();
  const linkMatch = trimmed.match(/^https?:\/\/t\.me\/(?:s\/)?([A-Za-z0-9_]+)/i);
  if (linkMatch?.[1]) return linkMatch[1];
  if (trimmed.startsWith('@')) return trimmed.slice(1);
  return trimmed;
}
