import Link from 'next/link';
import { categories } from '@ehson/shared';
import { api, maybe, type Campaign } from '../../lib/api';
import { t, webLocale } from '../../lib/i18n';
import { CampaignCards } from '../ui';

type Filters = {
  category?: string;
  region?: string;
  urgent?: string;
  offset?: string;
};
export default async function Feed({
  searchParams,
}: {
  searchParams: Promise<Filters>;
}) {
  const [locale, search] = await Promise.all([webLocale(), searchParams]);
  const copy = t(locale);
  const filter = categories.find((category) => category === search.category);
  const region =
    typeof search.region === 'string' ? search.region.trim().slice(0, 80) : '';
  const urgent = search.urgent === 'true';
  const offset = Number.isSafeInteger(Number(search.offset))
    ? Math.min(Math.max(Number(search.offset), 0), 100_000)
    : 0;
  const query = new URLSearchParams({ limit: '12' });
  if (filter) query.set('category', filter);
  if (region) query.set('region', region);
  if (urgent) query.set('urgent', 'true');
  const announcedQuery = new URLSearchParams(query);
  announcedQuery.delete('urgent');
  query.set('offset', String(offset));
  const [campaigns, announced] = await Promise.all([
    maybe(api<Campaign[]>('/campaigns?' + query)),
    offset === 0 && !urgent
      ? maybe(api<Campaign[]>('/campaigns/announcements?' + announcedQuery))
      : Promise.resolve(null),
  ]);
  const page = (start: number) =>
    '/ehson?' +
    new URLSearchParams({
      ...Object.fromEntries(query),
      offset: String(start),
    });
  return (
    <div className="shell section">
      <h1>{copy('charity')}</h1>
      <form action="/ehson" className="grid forms filters">
        <label>
          {copy('category')}
          <select name="category" defaultValue={filter ?? ''}>
            <option value="">{copy('all')}</option>
            {categories.map((item) => (
              <option key={item} value={item}>
                {copy(item)}
              </option>
            ))}
          </select>
        </label>
        <label>
          {copy('region')}
          <input name="region" maxLength={80} defaultValue={region} />
        </label>
        <label className="flex! min-h-11 items-center">
          <input
            type="checkbox"
            name="urgent"
            value="true"
            defaultChecked={urgent}
          />{' '}
          {copy('urgent')}
        </label>
        <button className="button">{copy('filter')}</button>
      </form>
      <CampaignCards items={campaigns} locale={locale} />
      <div className="flex gap-6 mt-4">
        {offset > 0 && (
          <Link href={page(Math.max(0, offset - 12))}>{copy('back')}</Link>
        )}
        {campaigns?.length === 12 && offset < 100_000 && (
          <Link href={page(offset + 12)}>{copy('more')}</Link>
        )}
      </div>
      {Boolean(announced?.length) && (
        <section className="section">
          <h2>{copy('announced')}</h2>
          <CampaignCards items={announced} locale={locale} />
        </section>
      )}
    </div>
  );
}
