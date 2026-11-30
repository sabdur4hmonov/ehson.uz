import Link from 'next/link';
import type { ReactNode } from 'react';
import { locales } from '@ehson/shared';
import { adminLocale, languages, t } from '../lib/i18n';
import { configureLanguage, logout } from './actions';
import { api, maybe, session } from '../lib/api';
import './styles.css';

export const metadata = { title: 'ehson.uz' };

export default async function Layout({ children }: { children: ReactNode }) {
  const [locale, authenticated] = await Promise.all([adminLocale(), session()]);
  const text = t(locale);
  const admin = authenticated?.actor.roles.includes('ADMIN');
  const sos = admin
    ? await maybe(api<{ enabled: boolean }>('/sos/config'))
    : null;
  return (
    <html lang={locale}>
      <body>
        <header>
          <div className="bar">
            <Link href="/" className="brand">
              ehson<span>.uz</span>
            </Link>
            <form
              action={configureLanguage}
              className="languages"
              aria-label={text('language')}
            >
              {locales.map((tag) => (
                <button
                  type="submit"
                  name="locale"
                  value={tag}
                  aria-pressed={tag === locale}
                  key={tag}
                  lang={tag}
                >
                  {languages[tag]}
                </button>
              ))}
            </form>
            {authenticated && (
              <form action={logout}>
                <button>{text('logout')}</button>
              </form>
            )}
          </div>
        </header>
        <div className={authenticated ? 'workspace' : 'login'}>
          {authenticated && (
            <nav aria-label={text('dashboard')}>
              <Link href="/">{text('queue')}</Link>
              {admin && (
                <>
                  <Link href="/payouts">{text('payouts')}</Link>
                  <Link href="/mosques">{text('mosques')}</Link>
                  <Link href="/hashar">{text('hashar')}</Link>
                  <Link href="/bakery">{text('bakery')}</Link>
                  <Link href="/blood">{text('blood')}</Link>
                  <Link href="/natura">{text('natura')}</Link>
                  {sos?.enabled && <Link href="/sos">{text('sos')}</Link>}
                  <Link href="/funds">{text('funds')}</Link>
                  <Link href="/payees">{text('payees')}</Link>
                  <Link href="/donations">{text('unallocated')}</Link>
                  <Link href="/audit">{text('audit')}</Link>
                </>
              )}
            </nav>
          )}
          <main>{children}</main>
        </div>
      </body>
    </html>
  );
}
