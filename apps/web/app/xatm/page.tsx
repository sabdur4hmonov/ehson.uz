import Link from 'next/link';
import { api, maybe } from '../../lib/api';
import { t, webLocale } from '../../lib/i18n';
import {
  createKhatm,
  khatmLogin,
  khatmSignOut,
  markKhatmNotice,
  requestKhatmCode,
} from './actions';
import {
  khatmAccess,
  khatmApi,
  khatmPath,
  type KhatmSummary,
  type Notice,
} from './api';

export default async function KhatmList({
  searchParams,
}: {
  searchParams: Promise<{ otp?: string; error?: string }>;
}) {
  const [locale, query, token, groups] = await Promise.all([
    webLocale(),
    searchParams,
    khatmAccess(),
    maybe(api<KhatmSummary[]>('/khatms')),
  ]);
  const copy = t(locale);
  const notices = token
    ? await maybe(khatmApi<Notice[]>('/khatms/notices'))
    : [];
  return (
    <section className="shell section">
      <h1>{copy('khatm')}</h1>
      {query.error && <p role="alert">{copy('failed')}</p>}
      {query.otp && <p role="status">{copy('khatmOtpSent')}</p>}
      {token ? (
        <>
          <form action={khatmSignOut}>
            <button>{copy('khatmSignOut')}</button>
          </form>
          <form action={createKhatm} className="forms panel">
            <label>
              {copy('khatmTitle')}
              <input name="title" required maxLength={120} />
            </label>
            <label>
              {copy('khatmIntention')}
              <input name="intention" required maxLength={240} />
            </label>
            <label>
              {copy('deadline')}
              <input name="deadline" type="date" required />
            </label>
            <label>
              <input type="checkbox" name="invite" /> {copy('khatmPrivate')}
            </label>
            <button className="button">{copy('khatmCreate')}</button>
          </form>
        </>
      ) : (
        <form action={khatmLogin} className="forms panel">
          <label>
            {copy('khatmPhone')}
            <input type="tel" name="phone" placeholder="+998" required />
          </label>
          <button formAction={requestKhatmCode} formNoValidate>
            {copy('khatmOtp')}
          </button>
          <label>
            {copy('khatmCode')}
            <input
              name="code"
              required
              inputMode="numeric"
              autoComplete="one-time-code"
            />
          </label>
          <button className="button">{copy('khatmLogin')}</button>
        </form>
      )}
      {notices?.map((notice) => (
        <div key={notice.khatmId} className="panel mt-4">
          <p>
            {copy('khatmComplete')} · {notice.khatm.title}
          </p>
          <form action={markKhatmNotice.bind(null, notice.khatmId)}>
            <button>{copy('khatmDone')}</button>
          </form>
        </div>
      ))}
      <div className="grid mt-4">
        {groups?.length ? (
          groups.map((group) => (
            <article className="panel" key={group.id}>
              <h2>
                <Link href={khatmPath(group.id)}>{group.title}</Link>
              </h2>
              <p>{group.intention}</p>
            </article>
          ))
        ) : (
          <p>{copy(groups ? 'empty' : 'unavailable')}</p>
        )}
      </div>
    </section>
  );
}
