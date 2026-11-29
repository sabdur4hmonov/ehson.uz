import { setTimeout as delay } from 'node:timers/promises';
import { GrammyError, type Api } from 'grammy';

export type BotApi = ReturnType<typeof internalApi>;
type Publication = {
  id: string;
  attemptId: string;
  campaignId: string;
  text: string;
};

export function internalApi(api: URL, key: string) {
  return async <T>(path: string, body?: object): Promise<T> => {
    const response = await fetch(new URL('/telegram/bot/' + path, api), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-ehson-telegram-key': key,
      },
      body: JSON.stringify(body ?? {}),
      signal: AbortSignal.timeout(6000),
    });
    if (!response.ok) throw new Error('Bot API request failed');
    return response.json() as Promise<T>;
  };
}

export async function postPublications(
  telegram: Pick<Api, 'sendMessage'>,
  api: BotApi,
  channel: string,
  website: URL,
  signal: AbortSignal,
) {
  while (!signal.aborted) {
    try {
      const { publication } = await api<{ publication: Publication | null }>(
        'publications/claim',
      );
      if (publication) {
        let outcome = 'SENT';
        let retryAfterSec: number | undefined;
        try {
          const link = new URL(
            '/ehson/' + encodeURIComponent(publication.campaignId),
            website,
          );
          await telegram.sendMessage(
            channel,
            publication.text + '\n\n' + link.href,
            {
              link_preview_options: { is_disabled: true },
            },
          );
        } catch (error) {
          if (error instanceof GrammyError && error.error_code === 429) {
            outcome = 'RATE_LIMITED';
            retryAfterSec = Math.min(86400, error.parameters.retry_after ?? 5);
          } else {
            outcome =
              error instanceof GrammyError && error.error_code < 500
                ? 'REJECTED'
                : 'UNKNOWN';
          }
        }
        await api('publications/finish', {
          id: publication.id,
          attemptId: publication.attemptId,
          outcome,
          retryAfterSec,
        });
      }
    } catch {
      // The API does not retry a delivery when its outcome is uncertain.
      process.stderr.write('Telegram publication check failed.\n');
    }
    await delay(2000, undefined, { signal }).catch(() => undefined);
  }
}
