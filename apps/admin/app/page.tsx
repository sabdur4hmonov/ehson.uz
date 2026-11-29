import Link from 'next/link';
import { campaignStates, formatMoney, type CampaignState } from '@ehson/shared';
import { api, maybe, requireStaff } from '../lib/api';
import { adminLocale, t } from '../lib/i18n';
import { Empty } from './ui';

type Item = {
  id: string;
  title: string;
  state: CampaignState;
  region: string;
  targetTiyin: string;
};
export default async function Queue({
  searchParams,
}: {
  searchParams: Promise<{ state?: string; offset?: string }>;
}) {
  const [{ token }, locale, search] = await Promise.all([
    requireStaff(),
    adminLocale(),
    searchParams,
  ]);
  const text = t(locale);
  const state = campaignStates.find((item) => item === search.state);
  const offset = /^\d{1,6}$/.test(search.offset ?? '')
    ? Math.min(Number(search.offset), 100_000)
    : 0;
  const params = new URLSearchParams({
    offset: String(offset),
    ...(state ? { state } : {}),
  });
  const queue = await maybe(
    api<Item[]>('/verification/queue?' + params, { token }),
  );
  const page = (start: number) =>
    '/?' +
    new URLSearchParams({
      ...Object.fromEntries(params),
      offset: String(start),
    });
  return (
    <>
      <h1>{text('queue')}</h1>
      <form action="/" className="forms panel">
        <label>
          {text('state')}
          <select name="state" defaultValue={state ?? ''}>
            <option value="">{text('all')}</option>
            {campaignStates.map((item) => (
              <option key={item} value={item}>
                {text(item)}
              </option>
            ))}
          </select>
        </label>
        <button className="primary">{text('filter')}</button>
      </form>
      {queue?.length ? (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>{text('title')}</th>
                <th>{text('state')}</th>
                <th>{text('region')}</th>
                <th>{text('goal')}</th>
              </tr>
            </thead>
            <tbody>
              {queue.map((item) => (
                <tr key={item.id}>
                  <td>
                    <Link href={`/campaigns/${item.id}`}>{item.title}</Link>
                  </td>
                  <td>{text(item.state)}</td>
                  <td>{item.region}</td>
                  <td>{formatMoney(BigInt(item.targetTiyin), locale)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <Empty loaded={Boolean(queue)} text={text} />
      )}
      <div className="forms mt-3">
        {offset > 0 && (
          <Link className="button" href={page(Math.max(0, offset - 40))}>
            {text('previous')}
          </Link>
        )}
        {queue?.length === 40 && offset < 100_000 && (
          <Link className="button" href={page(offset + 40)}>
            {text('next')}
          </Link>
        )}
      </div>
    </>
  );
}
