import { notFound } from 'next/navigation';
import { donationTypes } from '@ehson/shared';
import { api, maybe, type Campaign } from '../../../lib/api';
import { t, webLocale } from '../../../lib/i18n';
import { date, money, Progress } from '../../ui';
import { TelegramDonate } from '../client';

export default async function TelegramCampaign({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const [locale, campaign] = await Promise.all([
    webLocale(),
    maybe(api<Campaign>('/campaigns/' + encodeURIComponent(id))),
  ]);
  if (!campaign) notFound();
  const copy = t(locale);
  const bot = process.env.TELEGRAM_BOT_USERNAME ?? '';
  const details = [
    [copy('target'), money(campaign.targetTiyin, locale)],
    [copy('deadline'), date(campaign.deadline, locale)],
    [copy('fund'), campaign.fund.name],
    [copy('bank'), campaign.fund.bankAccount],
    [copy('contact'), campaign.fund.contacts],
  ];
  return (
    <article className="shell section">
      <h1>{campaign.title}</h1>
      <p>{campaign.purpose}</p>
      <div className="panel mt-4">
        <dl className="definition">
          {details.map(([label, value]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
        <Progress item={campaign} locale={locale} />
        <p>
          {copy('collected')} · {money(campaign.collectedTiyin, locale)}
        </p>
        {campaign.state === 'ANNOUNCED' && <p>{copy('announced')}</p>}
        {campaign.closingSummary && (
          <p>
            {copy('zakatPortion')} ·{' '}
            {money(campaign.closingSummary.zakatTiyin, locale)}
          </p>
        )}
      </div>
      {campaign.state === 'COLLECTING' &&
        Date.parse(campaign.deadline) > Date.now() && (
          <div className="panel mt-4">
            <TelegramDonate
              id={id}
              locale={locale}
              botName={
                /^[A-Za-z][A-Za-z_0-9]{4,31}$/.test(bot) ? bot : undefined
              }
              message={{
                open: copy('telegramOpen'),
                link: copy('telegramLink'),
                button: copy('telegramLinkButton'),
                reopen: copy('telegramReopen'),
              }}
              bakery={
                campaign.bakeryOffer
                  ? {
                      ...campaign.bakeryOffer,
                      quantityLabel: copy('bakeryQuantity'),
                      unitPriceLabel: copy('bakeryUnitPrice'),
                    }
                  : undefined
              }
              labels={{
                amount: copy('amount'),
                type: copy('type'),
                anonymous: copy('anonymous'),
                submit: copy('donate'),
                invalid: copy('invalid'),
                failed: copy('failed'),
                options: donationTypes
                  .filter((type) => type !== 'ZAKAT' || campaign.zakatEligible)
                  .map((type) => ({ key: type, label: copy(type) })),
              }}
            />
          </div>
        )}
    </article>
  );
}
