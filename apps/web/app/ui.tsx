import Link from 'next/link';
import { formatMoney, type Locale } from '@ehson/shared';
import type { Campaign, Totals } from '../lib/api';
import { t } from '../lib/i18n';

export function money(value: string, locale: Locale) {
  return formatMoney(BigInt(value), locale);
}
export function date(value: string, locale: Locale) {
  return new Intl.DateTimeFormat(locale, {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'Asia/Tashkent',
  }).format(new Date(value));
}

export function Progress({ item, locale }: { item: Campaign; locale: Locale }) {
  const target = BigInt(item.targetTiyin);
  const ratio =
    target > 0n
      ? Math.min(
          100,
          Number((BigInt(item.collectedTiyin) * 1000n) / target) / 10,
        )
      : 0;
  return (
    <progress
      className="progress"
      max={100}
      value={ratio}
      aria-label={t(locale)('collected')}
    />
  );
}

export function CampaignCards({
  items,
  locale,
  basePath = '/ehson',
}: {
  items: Campaign[] | null;
  locale: Locale;
  basePath?: '/ehson' | '/tg';
}) {
  const copy = t(locale);
  if (!items?.length)
    return <p className="muted">{copy(items ? 'empty' : 'unavailable')}</p>;
  return (
    <div className="grid">
      {items.map((item) => (
        <article className="panel" key={item.id}>
          <p className="muted">
            {copy(item.category)} · {item.region}
          </p>
          <h3>
            <Link href={`${basePath}/${item.id}`}>{item.title}</Link>
          </h3>
          {item.state === 'ANNOUNCED' && item.announcedAt ? (
            <p>
              {copy('announced')} ·{' '}
              {date(
                new Date(Date.parse(item.announcedAt) + 86400000).toISOString(),
                locale,
              )}
            </p>
          ) : (
            <>
              <Progress item={item} locale={locale} />
              <p className="amount">
                {money(item.collectedTiyin, locale)}{' '}
                <span className="muted">
                  / {money(item.targetTiyin, locale)}
                </span>
              </p>
            </>
          )}
        </article>
      ))}
    </div>
  );
}

export function TotalsCards({
  totals,
  locale,
  brief = false,
}: {
  totals: Totals | null;
  locale: Locale;
  brief?: boolean;
}) {
  const copy = t(locale);
  if (!totals) return <p className="muted">{copy('unavailable')}</p>;
  const stats = [
    ['totalCollected', money(totals.collectedTiyin, locale)],
    ['paid', money(totals.paidOutTiyin, locale)],
    ['zakatPortion', money(totals.zakatTiyin, locale)],
    ['zakatPaid', money(totals.zakatPaidOutTiyin, locale)],
    ['helped', new Intl.NumberFormat(locale).format(totals.campaignsHelped)],
    [
      'beneficiaries',
      new Intl.NumberFormat(locale).format(totals.beneficiariesCount),
    ],
  ] as const;
  return (
    <dl className="grid">
      {(brief ? [stats[0], stats[1], stats[5]] : stats).map(
        ([label, value]) => (
          <div className="panel" key={label}>
            <dt className="muted">{copy(label)}</dt>
            <dd className="amount text-xl">{value}</dd>
          </div>
        ),
      )}
    </dl>
  );
}
