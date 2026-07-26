import { describe, it, expect } from 'vitest';
import {
  renderTemplate,
  extractPlaceholders,
  validateTemplate,
} from '../src/services/template.service.js';

describe('renderTemplate', () => {
  it('substitutes the recipient first name', () => {
    const out = renderTemplate('Hi {{first_name}}, I help founders with X, want to chat?', {
      first_name: 'Rohan',
    });
    expect(out).toBe('Hi Rohan, I help founders with X, want to chat?');
  });

  it('substitutes every supported variable', () => {
    const out = renderTemplate('{{first_name}} {{last_name}} / {{full_name}} / @{{username}}', {
      first_name: 'Priya',
      last_name: 'Sharma',
      username: 'priyas',
    });
    expect(out).toBe('Priya Sharma / Priya Sharma / @priyas');
  });

  it('replaces every occurrence, not just the first', () => {
    expect(renderTemplate('{{first_name}}? Yes, {{first_name}}.', { first_name: 'Meera' })).toBe(
      'Meera? Yes, Meera.',
    );
  });

  it('tolerates whitespace and mixed case inside the braces', () => {
    expect(renderTemplate('Hi {{ First_Name }}', { first_name: 'Arjun' })).toBe('Hi Arjun');
  });

  // The failure that actually matters: a member with no first name must not
  // produce "Hi ," going out to a real person.
  it.each([
    ['null', null],
    ['undefined', undefined],
    ['empty string', ''],
    ['whitespace only', '   '],
  ])('falls back when first_name is %s', (_label, value) => {
    expect(renderTemplate('Hi {{first_name}}!', { first_name: value })).toBe('Hi there!');
  });

  it('honours a custom fallback', () => {
    expect(renderTemplate('Hi {{first_name}}', { first_name: null }, { fallback: 'friend' })).toBe(
      'Hi friend',
    );
  });

  it('trims stray whitespace around a real name', () => {
    expect(renderTemplate('Hi {{first_name}}', { first_name: '  Sneha  ' })).toBe('Hi Sneha');
  });

  it('builds full_name from the parts when it is not supplied', () => {
    expect(renderTemplate('{{full_name}}', { first_name: 'Vikram', last_name: 'Rao' })).toBe(
      'Vikram Rao',
    );
  });

  it('does not leave a dangling space when only a first name exists', () => {
    expect(renderTemplate('{{full_name}}', { first_name: 'Karan', last_name: null })).toBe('Karan');
  });

  // A typo'd placeholder must not abort a campaign mid-run.
  it('falls back rather than throwing on an unknown placeholder', () => {
    expect(renderTemplate('Hi {{company}}', { first_name: 'Rohan' })).toBe('Hi there');
  });

  it('leaves text without placeholders untouched', () => {
    expect(renderTemplate('No variables here.', { first_name: 'Rohan' })).toBe(
      'No variables here.',
    );
  });

  it('ignores single braces', () => {
    expect(renderTemplate('Save {50%} today', { first_name: 'Rohan' })).toBe('Save {50%} today');
  });
});

describe('extractPlaceholders', () => {
  it('lists each distinct placeholder once', () => {
    expect(
      extractPlaceholders('{{first_name}} {{last_name}} {{first_name}}').sort(),
    ).toEqual(['first_name', 'last_name']);
  });

  it('returns nothing for a plain string', () => {
    expect(extractPlaceholders('hello')).toEqual([]);
  });
});

describe('validateTemplate', () => {
  it('accepts a template using supported variables', () => {
    expect(validateTemplate('Hi {{first_name}}, ...').valid).toBe(true);
  });

  it('rejects an empty body', () => {
    const result = validateTemplate('   ');
    expect(result.valid).toBe(false);
    expect(result.errors[0]).toMatch(/empty/i);
  });

  it('rejects an unknown placeholder before it can be saved', () => {
    const result = validateTemplate('Hi {{company_name}}');
    expect(result.valid).toBe(false);
    expect(result.errors[0]).toMatch(/company_name/);
  });

  it("rejects a body past Telegram's 4096 character limit", () => {
    expect(validateTemplate('x'.repeat(4097)).valid).toBe(false);
  });
});
