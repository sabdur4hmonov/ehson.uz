import Link from 'next/link';
import { api, maybe, type Campaign, type Totals } from '../lib/api';
import { t, webLocale } from '../lib/i18n';
import { CampaignCards, TotalsCards } from './ui';

export default async function Home() {
  const locale = await webLocale();
  const copy = t(locale);
  const [urgent, announced, totals] = await Promise.all([
    maybe(api<Campaign[]>('/campaigns?urgent=true&limit=3')),
    maybe(api<Campaign[]>('/campaigns/announcements?limit=3')),
    maybe(api<Totals>('/transparency')),
  ]);
  return (
    <>
      <section className="hero">
        <div className="shell hero-inner">
          <div className="hero-art" aria-hidden="true" />
          <h1>{copy('headline')}</h1>
          <p>{copy('intro')}</p>
          <Link href="/ehson" className="button">
            {copy('explore')}
          </Link>
        </div>
      </section>
      <section className="shell section">
        <h2>{copy('urgent')}</h2>
        <CampaignCards items={urgent} locale={locale} />
      </section>
      {Boolean(announced?.length) && (
        <section className="shell section pt-0">
          <h2>{copy('announced')}</h2>
          <CampaignCards items={announced} locale={locale} />
        </section>
      )}
      <section className="shell section pt-0">
        <h2>
          <Link href="/shaffoflik">{copy('transparency')}</Link>
        </h2>
        <TotalsCards totals={totals} locale={locale} brief />
      </section>
      <section className="shell section pt-0">
        <h2>{copy('app')}</h2>
        <p id="download-status" className="muted">
          {copy('soon')}
        </p>
        <div className="mt-3 flex gap-3">
          {['Android', 'iOS'].map((platform) => (
            <span
              key={platform}
              aria-disabled="true"
              aria-describedby="download-status"
              className="rounded-md border border-[#c4d3c8] px-4 py-2 font-semibold text-[#496355]"
            >
              {platform}
            </span>
          ))}
        </div>
      </section>
    </>
  );
}
