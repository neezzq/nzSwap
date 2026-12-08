// Interactive sign-in to Telegram. Run it yourself in a terminal on the server:
//   docker compose run --rm market npm run tg:login
// Phone number, login code and 2FA password are typed here and go only to Telegram.
// The session is saved in the data volume (data/tg-session.sqlite), outside the repository.

import { config, telegramConfigured } from './config.ts';
import { newClient } from './sources/telegram.ts';

if (!telegramConfigured()) {
  console.error('Set TG_API_ID and TG_API_HASH in .env first (my.telegram.org → API development tools).');
  process.exit(1);
}

const tg = newClient();
try {
  const me = await tg.start({
    phone: () => tg.input('Phone number (international format): '),
    code: () => tg.input('Login code from Telegram: '),
    password: () => tg.input('Two-step verification password: '),
  });
  console.log(`Signed in as ${me.displayName} (id ${me.id}). Session saved to ${config.tgSession}.`);
  console.log('Restart the service to use it: docker compose restart market');
} finally {
  await tg.destroy();
}
