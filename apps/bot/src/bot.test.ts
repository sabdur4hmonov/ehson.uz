import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { BotConfig, Context } from 'grammy';
import { createBot } from './bot';
import { prayerTimes } from './prayer';

test('resolves localized city names and computes the Tashkent calendar day', async () => {
  const schedule = await prayerTimes(
    'Самарканд',
    'uz-Latn',
    new Date('2026-11-28T21:00:00Z'),
  );
  assert.equal(schedule?.name, 'Samarqand');
  assert.equal(schedule.date, '2026-11-29');
  assert.equal(schedule.official, false);
  const values = Object.values(schedule.scheduled);
  assert.deepEqual(values, [...values].sort());
  assert.equal(await prayerTimes('unknown', 'ru'), null);
});

test('handles the bot commands without contacting Telegram or the API', async (t) => {
  const botInfo = {
    id: 77,
    is_bot: true,
    first_name: 'Test',
    username: 'fixture_bot',
    can_join_groups: true,
    can_read_all_group_messages: false,
    supports_inline_queries: false,
    can_connect_to_business: false,
    has_main_web_app: false,
    has_topics_enabled: false,
    allows_users_to_create_topics: false,
    supports_guest_queries: false,
    needs_inline_query_location: false,
    has_topic_sidebar: false,
    can_manage_bots: false,
    supports_join_request_queries: false,
  } satisfies NonNullable<BotConfig<Context>['botInfo']>;
  const bot = createBot(
    '123:mock',
    new URL('https://example.test'),
    new URL('http://127.0.0.1:3001'),
    undefined,
    { botInfo },
  );
  const calls: Array<{ method: string; payload: unknown }> = [];
  t.mock.method(globalThis, 'fetch', async (url: URL) => {
    if (url.pathname === '/khatms')
      return Response.json([{ id: 'sample', title: 'Sample Khatm' }]);
    assert.equal(url.pathname + url.search, '/campaigns?urgent=true&limit=5');
    return Response.json([
      {
        id: 'sample',
        title: 'Sample campaign',
        collectedTiyin: '100000',
        targetTiyin: '1000000',
      },
    ]);
  });
  bot.api.config.use(async (_previous, method, payload) => {
    calls.push({ method, payload });
    return { ok: true, result: true } as never;
  });

  const from = { id: 99, is_bot: false, first_name: 'Fixture' };
  const chat = { id: from.id, type: 'private' as const, first_name: 'Fixture' };
  let updateId = 1;
  async function command(text: string) {
    const update_id = updateId++;
    await bot.handleUpdate({
      update_id,
      message: {
        message_id: update_id,
        date: 0,
        from,
        chat,
        text,
        entities: [
          { type: 'bot_command', offset: 0, length: text.split(' ')[0].length },
        ],
      },
    });
  }
  await command('/start');
  assert.match(JSON.stringify(calls.at(-1)), /locale:uz-Latn/);
  await bot.handleUpdate({
    update_id: updateId++,
    callback_query: {
      id: 'locale-test',
      chat_instance: 'fixture',
      from,
      data: 'locale:ru',
    },
  });
  await command('/yordam');
  assert.match(JSON.stringify(calls.at(-1)), /расписание/);
  await command('/namoz Samarqand');
  assert.match(JSON.stringify(calls.at(-1)), /Самарканд/);
  await command('/ehson');
  assert.match(JSON.stringify(calls.at(-1)), /Sample campaign/);
  await command('/zakot');
  assert.match(
    JSON.stringify(calls.at(-1)),
    /https:\/\/example\.test\/tg\/zakot/,
  );
  await command('/xatm');
  assert.match(
    JSON.stringify(calls.at(-1)),
    /https:\/\/example\.test\/xatm\/sample/,
  );
});
