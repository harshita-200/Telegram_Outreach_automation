import { describe, it, expect } from 'vitest';
import { classifyError } from '../src/lib/errors.js';
import { fakeTelegramError } from '../src/telegram/mock.client.js';

/**
 * Misclassifying here is the most expensive bug available: a PEER_FLOOD treated
 * as a retry keeps hammering an already-flagged account.
 */
describe('classifyError', () => {
  describe('FloodWait - Telegram pacing us', () => {
    it('reads the wait from the GramJS `seconds` field', () => {
      const result = classifyError(fakeTelegramError('FLOOD_WAIT_X', 42));
      expect(result.kind).toBe('flood_wait');
      expect(result.waitSeconds).toBe(42);
    });

    it('parses the duration out of the message when there is no field', () => {
      const result = classifyError(new Error('FLOOD_WAIT_120'));
      expect(result.kind).toBe('flood_wait');
      expect(result.waitSeconds).toBe(120);
    });

    it('backs off conservatively when no duration can be read', () => {
      const result = classifyError(new Error('FLOOD'));
      expect(result.kind).toBe('flood_wait');
      expect(result.waitSeconds).toBe(60);
    });
  });

  describe('PeerFlood - the account itself is flagged', () => {
    // PEER_FLOOD contains "FLOOD", so a regression in classifier ordering is
    // caught here rather than by a banned account.
    it('is an abort, not a flood wait', () => {
      const result = classifyError(fakeTelegramError('PEER_FLOOD'));
      expect(result.kind).toBe('abort_campaign');
    });

    it('treats a revoked session as an abort too', () => {
      expect(classifyError(new Error('AUTH_KEY_UNREGISTERED')).kind).toBe('abort_campaign');
    });
  });

  describe('privacy - a normal outcome, not a failure', () => {
    it.each(['USER_PRIVACY_RESTRICTED', 'USER_IS_BLOCKED', 'PEER_ID_INVALID'])(
      'classifies %s as privacy',
      (code) => {
        expect(classifyError(fakeTelegramError(code)).kind).toBe('privacy');
      },
    );
  });

  describe('permanent', () => {
    it.each(['USER_DEACTIVATED', 'INPUT_USER_DEACTIVATED'])('classifies %s as permanent', (code) => {
      expect(classifyError(fakeTelegramError(code)).kind).toBe('permanent');
    });
  });

  describe('retry - the default', () => {
    it.each([
      new Error('socket hang up'),
      new Error('ETIMEDOUT'),
      new Error('Internal server error'),
    ])('treats an unrecognised error as retryable', (err) => {
      expect(classifyError(err).kind).toBe('retry');
    });

    it('does not throw on a null or undefined error', () => {
      expect(classifyError(null).kind).toBe('retry');
      expect(classifyError(undefined).kind).toBe('retry');
    });
  });

  it('reads the error text from GramJS `className` when set', () => {
    const err = Object.assign(new Error('rpc failed'), {
      className: 'UserPrivacyRestrictedError',
    });
    // className carries the information the message does not.
    expect(classifyError(err).kind).toBe('privacy');
  });
});
