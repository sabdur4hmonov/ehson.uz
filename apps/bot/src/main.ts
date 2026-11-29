import { createBot } from './bot';
import { internalApi, postPublications } from './internal';

async function main() {
  const token = process.env.TELEGRAM_BOT_TOKEN?.trim();
  if (!token) {
    process.stdout.write('Telegram bot is in local mode.\n');
    return;
  }
  const web = new URL(process.env.TELEGRAM_WEB_URL ?? 'http://localhost:3000');
  const api = new URL(process.env.API_URL ?? 'http://127.0.0.1:3001');
  const secret = process.env.TELEGRAM_INTERNAL_SECRET ?? '';
  if (web.protocol !== 'https:')
    throw new Error('TELEGRAM_WEB_URL must use HTTPS');
  if (secret.length < 32)
    throw new Error('TELEGRAM_INTERNAL_SECRET must be configured');
  const internal = internalApi(api, secret);
  const bot = createBot(token, web, api, internal);
  bot.catch(() => process.stderr.write('Telegram update failed.\n'));
  const stop = new AbortController();
  const shutdown = () => {
    stop.abort();
    void bot.stop();
  };
  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);
  const channel = process.env.TELEGRAM_CHANNEL_ID?.trim();
  try {
    await Promise.all([
      bot.start(),
      channel
        ? postPublications(bot.api, internal, channel, web, stop.signal)
        : undefined,
    ]);
  } finally {
    stop.abort();
  }
}

void main().catch(() => {
  process.stderr.write('Telegram bot startup failed.\n');
  process.exitCode = 1;
});
