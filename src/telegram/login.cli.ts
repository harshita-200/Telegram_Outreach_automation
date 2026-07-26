/**
 * `npm run login` - the one-time OTP flow.
 *
 * Prints a session string and writes it into .env, after which the app connects
 * silently. Run it again if Telegram ever revokes the session.
 */
import { TelegramClient } from 'telegram';
import { StringSession } from 'telegram/sessions/index.js';
import input from 'input';
import { writeFileSync, readFileSync, existsSync } from 'node:fs';
import { requireTelegramCredentials, env } from '../config/env.js';

async function main() {
  const { apiId, apiHash, phone } = requireTelegramCredentials();

  if (env.TELEGRAM_SESSION) {
    const reuse = await input.confirm(
      'A TELEGRAM_SESSION already exists in .env. Replace it with a new login?',
      { default: false },
    );
    if (!reuse) {
      console.log('Keeping the existing session. Nothing changed.');
      return;
    }
  }

  const client = new TelegramClient(new StringSession(''), apiId, apiHash, {
    connectionRetries: 5,
  });

  console.log(`\nLogging in as ${phone} ...`);

  await client.start({
    phoneNumber: async () => phone,
    phoneCode: async () => await input.text('Enter the code Telegram just sent you: '),
    password: async () =>
      await input.password('Two-step verification password (leave blank if unused): '),
    // Returning true stops GramJS retrying the prompt loop after a hard failure
    // such as a bad api_hash.
    onError: async (err) => {
      console.error('Login error:', err.message);
      return true;
    },
  });

  const session = String(client.session.save());
  const me = await client.getMe();

  console.log(`\nLogged in as ${(me as { firstName?: string }).firstName ?? 'unknown'}.`);

  persistSession(session);

  await client.disconnect();
  process.exit(0);
}

function persistSession(session: string): void {
  const path = '.env';

  if (!existsSync(path)) {
    console.log('\nNo .env file found. Add this line to your .env manually:\n');
    console.log(`TELEGRAM_SESSION=${session}\n`);
    return;
  }

  const content = readFileSync(path, 'utf8');
  const line = `TELEGRAM_SESSION=${session}`;
  const updated = /^TELEGRAM_SESSION=.*$/m.test(content)
    ? content.replace(/^TELEGRAM_SESSION=.*$/m, line)
    : `${content.trimEnd()}\n${line}\n`;

  writeFileSync(path, updated, 'utf8');
  console.log('Session saved to .env (TELEGRAM_SESSION). Keep that file private.');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
