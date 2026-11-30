import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { cache } from 'react';
import { donationTypes } from '@ehson/shared';
import {
  ApiError,
  api,
  maybe,
  type Campaign,
  type Report,
} from '../../../lib/api';
import { t, webLocale } from '../../../lib/i18n';
import { date, money, Progress } from '../../ui';
import { Donate } from '../../forms';

type Props = { params: Promise<{ id: string }> };
const getCampaign = cache((id: string) =>
  api<Campaign>('/campaigns/' + encodeURIComponent(id)),
);

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const item = await maybe(getCampaign((await params).id));
  if (!item) return {};
  const description = item.purpose.slice(0, 180);
  return {
    title: item.title,
    description,
    openGraph: {
      type: 'website',
      siteName: 'ehson.uz',
      title: item.title,
      description,
      url: new URL(
        '/ehson/' + item.id,
        process.env.WEB_URL ?? 'http://localhost:3000',
      ).toString(),
    },
  };
}

export default async function Detail({ params }: Props) {
  const [{ id }, locale] = await Promise.all([params, webLocale()]);
  let item: Campaign;
  const copy = t(locale);
  try {
    item = await getCampaign(id);
  } catch (error) {
    if (error instanceof ApiError && [400, 404].includes(error.status))
      notFound();
    return (
      <div className="shell section">
        <h1>{copy('details')}</h1>
        <p>{copy('unavailable')}</p>
      </div>
    );
  }
  const reports = await maybe(api<Report[]>('/reports/campaign/' + item.id));
  const fields = [
    ['target', money(item.targetTiyin, locale)],
    ['deadline', date(item.deadline, locale)],
    ['fund', item.fund.name],
    ['bank', item.fund.bankAccount],
    ['contact', item.fund.contacts],
  ] as const;
  const eligible =
    item.state === 'COLLECTING' &&
    new Date(item.deadline).getTime() > Date.now();
  return (
    <article className="shell section">
      <p className="muted mb-2">
        {copy(item.category)} · {item.region}
      </p>
      <h1>{item.title}</h1>
      {item.displayName && <p className="muted">{item.displayName}</p>}
      <section className="panel mt-4" aria-label={copy('purpose')}>
        <h3>{copy('purpose')}</h3>
        <p className="whitespace-pre-line">{item.purpose}</p>
        <dl className="definition mt-4">
          {fields.map(([key, value]) => (
            <div key={key}>
              <dt>{copy(key)}</dt>
              <dd>{value}</dd>
            </div>
          ))}
          {item.announcedAt && (
            <div>
              <dt>{copy('launched')}</dt>
              <dd>{date(item.announcedAt, locale)}</dd>
            </div>
          )}
        </dl>
      </section>
      <section className="panel mt-4">
        <h3>{copy('collected')}</h3>
        <Progress item={item} locale={locale} />
        <p className="amount">
          {money(item.collectedTiyin, locale)} /{' '}
          {money(item.targetTiyin, locale)}
        </p>
        <p>
          {copy('zakatPortion')} · {money(item.zakatCollectedTiyin, locale)}
        </p>
        <p>
          {copy('verified')} · {item.steps.length}/5
        </p>
        {item.state === 'ANNOUNCED' && <p>{copy('announced')}</p>}
      </section>
      {eligible && (
        <section className="panel mt-4">
          <h3>{copy('donate')}</h3>
          <Donate
            id={item.id}
            locale={locale}
            bakery={
              item.bakeryOffer
                ? {
                    ...item.bakeryOffer,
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
                .filter((type) => type !== 'ZAKAT' || item.zakatEligible)
                .map((type) => ({ key: type, label: copy(type) })),
            }}
          />
        </section>
      )}
      <section className="mt-7">
        <h2>{copy('reports')}</h2>
        {item.closingSummary && (
          <div className="panel mb-4">
            <h3>{copy('finalReport')}</h3>
            <p>
              {copy('totalCollected')} ·{' '}
              {money(item.closingSummary.totalTiyin, locale)}
            </p>
            <p>
              {copy('zakatPortion')} ·{' '}
              {money(item.closingSummary.zakatTiyin, locale)}
            </p>
            <p>
              {copy('donors')} · {item.closingSummary.donorCount}
            </p>
            {BigInt(item.closingSummary.overshootTiyin) > 0n && (
              <p>
                {copy('overshoot')} ·{' '}
                {money(item.closingSummary.overshootTiyin, locale)}
              </p>
            )}
          </div>
        )}
        {reports === null ? (
          <p className="muted">{copy('unavailable')}</p>
        ) : reports.length === 0 ? (
          <p className="muted">{copy('noReports')}</p>
        ) : (
          <div className="grid">
            {reports.map((report) => (
              <div className="panel" key={report.id}>
                <h3>{copy(report.type)}</h3>
                <p className="whitespace-pre-line">{report.text}</p>
                {report.hasAttachment && (
                  <a className="underline" href={`/report/${report.id}`}>
                    {copy('download')}
                  </a>
                )}
              </div>
            ))}
          </div>
        )}
      </section>
    </article>
  );
}
