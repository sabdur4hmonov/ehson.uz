import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { maybe } from '../../../lib/api';
import { t, webLocale } from '../../../lib/i18n';
import { date } from '../../ui';
import { nextRound, updatePart } from '../actions';
import { khatmAccess, khatmApi, khatmPath, type KhatmDetail } from '../api';

export const metadata: Metadata = { referrer: 'no-referrer' };

export default async function GroupPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ invite?: string; error?: string }>;
}) {
  const [{ id }, query, locale, token] = await Promise.all([
    params,
    searchParams,
    webLocale(),
    khatmAccess(),
  ]);
  const invite =
    typeof query.invite === 'string' && /^[A-Za-z0-9_-]{32}$/.test(query.invite)
      ? query.invite
      : '';
  const path =
    '/khatms/' +
    encodeURIComponent(id) +
    (invite ? '?' + new URLSearchParams({ invite }) : '');
  const group = await maybe(khatmApi<KhatmDetail>(path));
  if (!group) notFound();
  const copy = t(locale);
  const active = !group.completedAt && Date.parse(group.deadline) > Date.now();
  const link = new URL(
    khatmPath(id, group.inviteCode ?? invite),
    process.env.WEB_URL ?? 'http://localhost:3000',
  );
  const share = new URL('https://t.me/share/url');
  share.searchParams.set('url', link.href);
  return (
    <article className="shell section">
      <h1>{group.title}</h1>
      <p>{group.intention}</p>
      <p>
        {copy('deadline')} · {date(group.deadline, locale)}
      </p>
      {group.completedAt && <p>{copy('khatmComplete')}</p>}
      {group.readingUrl ? (
        <a href={group.readingUrl} rel="noreferrer">
          {copy('khatmRead')}
        </a>
      ) : (
        group.reviewStatus === 'PENDING_EXPERTISE' && (
          <p className="muted">{copy('khatmReview')}</p>
        )
      )}
      {(group.visibility === 'PUBLIC' || group.inviteCode || invite) && (
        <p>
          <a href={share.href} rel="noreferrer">
            {copy('khatmShare')}
          </a>
        </p>
      )}
      {query.error && <p role="alert">{copy('failed')}</p>}
      {!token && <Link href="/xatm">{copy('khatmLogin')}</Link>}
      {group.completedAt && group.owner && (
        <form action={nextRound.bind(null, id, invite)} className="forms panel">
          <label>
            {copy('deadline')}
            <input type="date" name="deadline" required />
          </label>
          <button className="button">{copy('khatmNext')}</button>
        </form>
      )}
      <div className="grid mt-4">
        {group.parts.map((part) => (
          <div key={part.juz} className="panel">
            <p>
              {copy('khatmJuz')} {part.juz}
            </p>
            <p>
              {copy(
                part.status === 'FREE'
                  ? 'khatmFree'
                  : part.status === 'TAKEN'
                    ? 'khatmTaken'
                    : 'khatmDone',
              )}
            </p>
            {active &&
              token &&
              (part.status === 'FREE' ||
                (part.status === 'TAKEN' && part.mine)) && (
                <form
                  action={updatePart.bind(
                    null,
                    id,
                    invite,
                    part.juz,
                    part.status === 'FREE' ? 'take' : 'done',
                  )}
                >
                  <button className="button">
                    {copy(part.status === 'FREE' ? 'khatmTake' : 'khatmDone')}
                  </button>
                </form>
              )}
          </div>
        ))}
      </div>
    </article>
  );
}
