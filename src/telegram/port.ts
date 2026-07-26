/**
 * The seam between the application and Telegram.
 *
 * Only src/telegram/gramjs.client.ts imports GramJS; everything else depends on
 * this interface. That is what lets the entire test-suite run against
 * MockTelegramClient, where FloodWait and privacy errors happen on demand
 * instead of by luck.
 */

export interface RawMember {
  tgUserId: string;
  accessHash: string | null;
  username: string | null;
  firstName: string | null;
  lastName: string | null;
  phone: string | null;
  isBot: boolean;
  isPremium: boolean;
}

export interface ResolvedGroup {
  tgGroupId: string;
  accessHash: string | null;
  title: string | null;
  username: string | null;
  memberCount: number | null;
}

export interface SendTarget {
  tgUserId: string;
  accessHash: string | null;
  username: string | null;
}

export interface TelegramPort {
  connect(): Promise<void>;
  disconnect(): Promise<void>;
  isConnected(): boolean;

  /** Accepts @username, a t.me link, or a numeric id. */
  resolveGroup(identifier: string): Promise<ResolvedGroup>;

  /** Returning fewer than `limit` rows signals the end of the member list. */
  fetchMembers(identifier: string, offset: number, limit: number): Promise<RawMember[]>;

  sendMessage(target: SendTarget, text: string): Promise<void>;

  whoAmI(): Promise<{ tgUserId: string; username: string | null; firstName: string | null }>;
}
