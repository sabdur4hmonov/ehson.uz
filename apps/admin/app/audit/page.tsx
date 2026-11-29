import Link from 'next/link';
import { api, maybe, requireStaff } from '../../lib/api';
import { adminLocale, t } from '../../lib/i18n';
import { Empty, timestamp } from '../ui';

type Entry = {
  id: string;
  createdAt: string;
  actorId: string | null;
  entityId: string;
  action: string;
  metadata: Record<string, string | boolean | number> | null;
};

export default async function Audit({
  searchParams,
}: {
  searchParams: Promise<{ offset?: string }>;
}) {
  const [{ token }, locale, search] = await Promise.all([
    requireStaff(['ADMIN']),
    adminLocale(),
    searchParams,
  ]);
  const text = t(locale);
  const offset = /^\d{1,6}$/.test(search.offset ?? '')
    ? Math.min(Number(search.offset), 100_000)
    : 0;
  const entries = await maybe(
    api<Entry[]>('/audit?limit=50&offset=' + offset, { token }),
  );
  return (
    <>
      <h1>{text('audit')}</h1>
      {entries?.length ? (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                {(['date', 'event', 'entity', 'actor', 'note'] as const).map(
                  (item) => (
                    <th key={item}>{text(item)}</th>
                  ),
                )}
              </tr>
            </thead>
            <tbody>
              {entries.map((entry) => (
                <tr key={entry.id}>
                  <td>{timestamp(entry.createdAt, locale)}</td>
                  <td>{entry.action}</td>
                  <td>{entry.entityId}</td>
                  <td>{entry.actorId ?? '—'}</td>
                  <td>
                    {entry.metadata ? JSON.stringify(entry.metadata) : '—'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <Empty loaded={Boolean(entries)} text={text} />
      )}
      <div className="forms mt-3">
        {offset > 0 && (
          <Link
            className="button"
            href={`/audit?offset=${Math.max(0, offset - 50)}`}
          >
            {text('previous')}
          </Link>
        )}
        {entries?.length === 50 && offset < 100_000 && (
          <Link className="button" href={`/audit?offset=${offset + 50}`}>
            {text('next')}
          </Link>
        )}
      </div>
    </>
  );
}
