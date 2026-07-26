/** Maps a Telegram error onto the action the sender should take. */

export type FailureKind =
  | 'flood_wait'
  | 'privacy'
  | 'permanent'
  | 'abort_campaign'
  | 'retry';

export interface Classification {
  kind: FailureKind;
  waitSeconds?: number;
  message: string;
}

const PRIVACY_PATTERNS = [
  'USER_PRIVACY_RESTRICTED',
  'USER_IS_BLOCKED',
  'PEER_ID_INVALID',
  'USER_BANNED_IN_CHANNEL',
  'CHAT_WRITE_FORBIDDEN',
  'YOU_BLOCKED_USER',
];

const PERMANENT_PATTERNS = [
  'USER_DEACTIVATED',
  'INPUT_USER_DEACTIVATED',
  'USER_ID_INVALID',
  'BOT_GROUPS_BLOCKED',
];

/** These mean the account itself is flagged, so the whole campaign must stop. */
const ABORT_PATTERNS = ['PEER_FLOOD', 'USER_RESTRICTED', 'AUTH_KEY_UNREGISTERED', 'SESSION_REVOKED'];

function errorText(err: unknown): string {
  if (err === null || err === undefined) return '';
  if (typeof err === 'string') return err.toUpperCase();

  const e = err as Record<string, unknown>;
  return [
    typeof e.errorMessage === 'string' ? e.errorMessage : '',
    typeof e.message === 'string' ? e.message : '',
    typeof e.className === 'string' ? e.className : '',
    typeof e.constructor === 'function' ? e.constructor.name : '',
  ]
    .filter(Boolean)
    .join(' | ')
    .toUpperCase();
}

/**
 * GramJS surfaces the same condition as both `USER_PRIVACY_RESTRICTED` and
 * `UserPrivacyRestrictedError`; dropping underscores lets one pattern match both.
 */
const squash = (s: string): string => s.replace(/_/g, '');

function floodWaitSeconds(err: unknown, text: string): number | null {
  const e = err as Record<string, unknown>;
  if (typeof e?.seconds === 'number' && Number.isFinite(e.seconds)) {
    return Math.max(0, Math.floor(e.seconds));
  }
  const match = text.match(/FLOOD(?:_WAIT)?[_ ]?(?:X )?(\d+)/);
  if (match?.[1]) return parseInt(match[1], 10);
  return null;
}

export function classifyError(err: unknown): Classification {
  // `text` keeps underscores so the FLOOD_WAIT_42 duration stays parseable.
  const text = errorText(err);
  const flat = squash(text);
  const message = (err as Error)?.message ?? String(err);

  // Must precede the FLOOD check: PEER_FLOOD contains "FLOOD" but is far more
  // serious than FLOOD_WAIT.
  if (ABORT_PATTERNS.some((p) => flat.includes(squash(p)))) {
    return { kind: 'abort_campaign', message };
  }

  if (flat.includes('FLOOD')) {
    const seconds = floodWaitSeconds(err, text);
    if (seconds !== null) return { kind: 'flood_wait', waitSeconds: seconds, message };
    return { kind: 'flood_wait', waitSeconds: 60, message };
  }

  if (PRIVACY_PATTERNS.some((p) => flat.includes(squash(p)))) {
    return { kind: 'privacy', message };
  }

  if (PERMANENT_PATTERNS.some((p) => flat.includes(squash(p)))) {
    return { kind: 'permanent', message };
  }

  return { kind: 'retry', message };
}

export class CampaignAbortedError extends Error {
  constructor(public readonly reason: string) {
    super(reason);
    this.name = 'CampaignAbortedError';
  }
}
