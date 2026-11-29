import { formatMoney, locales, type Locale } from '@ehson/shared';
import {
  Bot,
  InlineKeyboard,
  Keyboard,
  type BotConfig,
  type Context,
} from 'grammy';
import { copy } from './copy';
import { prayerTimes, prayers } from './prayer';
import type { BotApi } from './internal';

type FeedItem = {
  id: string;
  title: string;
  collectedTiyin: string;
  targetTiyin: string;
};

export function createBot(
  token: string,
  web: URL,
  api: URL,
  internal?: BotApi,
  config?: BotConfig<Context>,
) {
  const bot = new Bot(token, { client: { timeoutSeconds: 10 }, ...config });
  const languages = new Map<number, Locale>();
  const localeFor = async (ctx: Context): Promise<Locale> => {
    if (!ctx.from) return 'uz-Latn';
    const cached = languages.get(ctx.from.id);
    if (cached) return cached;
    const settings = await internal?.<{ locale: Locale | null }>(
      'preferences',
      { telegramId: String(ctx.from.id) },
    ).catch(() => undefined);
    if (settings?.locale) {
      languages.set(ctx.from.id, settings.locale);
      return settings.locale;
    }
    return ctx.from.language_code?.startsWith('ru') ? 'ru' : 'uz-Latn';
  };

  bot.command('start', async (ctx) => {
    const locale = await localeFor(ctx);
    if (ctx.match === 'link' && ctx.chat.type === 'private') {
      await ctx.reply(copy(locale, 'shareOwn'), {
        reply_markup: new Keyboard()
          .requestContact(copy(locale, 'share'))
          .oneTime()
          .resized(),
      });
      return;
    }
    const choices = new InlineKeyboard()
      .text('O‘zbekcha', 'locale:uz-Latn')
      .text('Ўзбекча', 'locale:uz-Cyrl')
      .text('Русский', 'locale:ru');
    await ctx.reply(copy(locale, 'language'), { reply_markup: choices });
  });
  bot.callbackQuery(/^locale:(.+)$/, async (ctx) => {
    const locale = locales.find((value) => value === ctx.match[1]);
    if (!locale) {
      await ctx.answerCallbackQuery();
      return;
    }
    try {
      await internal?.('language', { telegramId: String(ctx.from.id), locale });
      languages.set(ctx.from.id, locale);
    } catch {
      await ctx.answerCallbackQuery(copy(locale, 'offline'));
      return;
    }
    await ctx.answerCallbackQuery(copy(locale, 'saved'));
    if (ctx.chat) await ctx.reply(copy(locale, 'help'));
  });
  bot.command('yordam', async (ctx) => {
    await ctx.reply(copy(await localeFor(ctx), 'help'));
  });
  bot.on('message:contact', async (ctx) => {
    if (ctx.chat.type !== 'private') return;
    const locale = await localeFor(ctx);
    const { contact } = ctx.message;
    const phone = '+' + contact.phone_number.replace(/\D/g, '');
    if (
      !internal ||
      contact.user_id !== ctx.from.id ||
      !/^\+998\d{9}$/.test(phone)
    ) {
      await ctx.reply(copy(locale, 'shareOwn'));
      return;
    }
    let response: { linked: boolean };
    try {
      response = await internal('contact', {
        telegramId: String(ctx.from.id),
        phone,
      });
    } catch {
      await ctx.reply(copy(locale, 'offline'));
      return;
    }
    await ctx.reply(copy(locale, response.linked ? 'linked' : 'unlinked'), {
      reply_markup: { remove_keyboard: true },
    });
  });
  bot.command('ehson', async (ctx) => {
    const locale = await localeFor(ctx);
    let message: string;
    try {
      const response = await fetch(
        new URL('/campaigns?urgent=true&limit=5', api),
        {
          signal: AbortSignal.timeout(5000),
        },
      );
      if (!response.ok) throw new Error('Campaign feed unavailable');
      const records = (await response.json()) as FeedItem[];
      message = records.length
        ? [
            copy(locale, 'urgent'),
            ...records.map((campaign) =>
              [
                campaign.title,
                formatMoney(BigInt(campaign.collectedTiyin), locale) +
                  ' / ' +
                  formatMoney(BigInt(campaign.targetTiyin), locale),
                new URL('/ehson/' + encodeURIComponent(campaign.id), web).href,
              ].join('\n'),
            ),
          ].join('\n\n')
        : copy(locale, 'empty');
    } catch {
      message = copy(locale, 'offline');
    }
    await ctx.reply(message, { link_preview_options: { is_disabled: true } });
  });
  bot.command('namoz', async (ctx) => {
    const locale = await localeFor(ctx);
    let message: string;
    try {
      const schedule = await prayerTimes(ctx.match.trim(), locale);
      message = schedule
        ? [
            schedule.name + ' · ' + schedule.date,
            ...prayers.map(
              (prayer) =>
                copy(locale, prayer) + ' · ' + schedule.scheduled[prayer],
            ),
            copy(locale, schedule.official ? 'official' : 'estimate'),
          ].join('\n')
        : copy(locale, 'city');
    } catch {
      message = copy(locale, 'offline');
    }
    await ctx.reply(message);
  });
  bot.command('zakot', async (ctx) => {
    const locale = await localeFor(ctx);
    if (ctx.chat.type !== 'private') {
      await ctx.reply(copy(locale, 'privateChat'));
      return;
    }
    const url = new URL('/tg/zakot', web);
    await ctx.reply(copy(locale, 'zakat'), {
      reply_markup: new InlineKeyboard().webApp(
        copy(locale, 'zakat'),
        url.href,
      ),
    });
  });
  bot.command('xatm', async (ctx) => {
    const label = copy(await localeFor(ctx), 'khatm');
    const url = new URL('/xatm', web);
    const buttons = new InlineKeyboard().url(label, url.href);
    try {
      const response = await fetch(new URL('/khatms', api), {
        signal: AbortSignal.timeout(5000),
      });
      if (response.ok) {
        const groups = (await response.json()) as {
          id: string;
          title: string;
        }[];
        for (const group of groups.slice(0, 5)) {
          buttons
            .row()
            .url(
              group.title,
              new URL('/xatm/' + encodeURIComponent(group.id), web).href,
            );
        }
      }
    } catch {
      // The website link remains available when the feed cannot be fetched.
    }
    await ctx.reply(label, { reply_markup: buttons });
  });
  return bot;
}
