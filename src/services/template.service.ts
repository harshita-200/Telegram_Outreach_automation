/** Message personalisation. A pure function over plain data, so it is exhaustively testable. */

export interface TemplateVars {
  first_name?: string | null;
  last_name?: string | null;
  username?: string | null;
  full_name?: string | null;
}

export interface RenderOptions {
  fallback?: string;
}

const PLACEHOLDER = /\{\{\s*([a-z_][a-z0-9_]*)\s*\}\}/gi;

/**
 * Substitutes {{variable}} placeholders. Missing values fall back to "there" so
 * "Hi {{first_name}}" degrades to "Hi there" rather than "Hi ,", and unknown
 * placeholders fall back rather than throwing - a typo should not abort a
 * campaign at message 3,000.
 */
export function renderTemplate(
  body: string,
  vars: TemplateVars,
  options: RenderOptions = {},
): string {
  const fallback = options.fallback ?? 'there';

  const resolved: Record<string, string | null | undefined> = {
    first_name: vars.first_name,
    last_name: vars.last_name,
    username: vars.username,
    full_name: vars.full_name ?? joinName(vars.first_name, vars.last_name),
  };

  return body.replace(PLACEHOLDER, (_match, rawName: string) => {
    const value = resolved[rawName.toLowerCase()];
    const cleaned = typeof value === 'string' ? value.trim() : '';
    return cleaned.length > 0 ? cleaned : fallback;
  });
}

function joinName(first?: string | null, last?: string | null): string {
  return [first, last]
    .map((p) => (typeof p === 'string' ? p.trim() : ''))
    .filter(Boolean)
    .join(' ');
}

export function extractPlaceholders(body: string): string[] {
  const found = new Set<string>();
  for (const match of body.matchAll(PLACEHOLDER)) {
    if (match[1]) found.add(match[1].toLowerCase());
  }
  return [...found];
}

export const SUPPORTED_VARIABLES = ['first_name', 'last_name', 'full_name', 'username'] as const;

/** Run at save time, so a bad placeholder is a form error rather than a bad campaign. */
export function validateTemplate(body: string): { valid: boolean; errors: string[] } {
  const errors: string[] = [];

  if (!body.trim()) errors.push('Template body cannot be empty.');
  if (body.length > 4096) errors.push('Telegram messages are limited to 4096 characters.');

  for (const name of extractPlaceholders(body)) {
    if (!SUPPORTED_VARIABLES.includes(name as (typeof SUPPORTED_VARIABLES)[number])) {
      errors.push(
        `Unknown placeholder {{${name}}}. Supported: ${SUPPORTED_VARIABLES.map((v) => `{{${v}}}`).join(', ')}`,
      );
    }
  }

  return { valid: errors.length === 0, errors };
}
