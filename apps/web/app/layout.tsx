import type { Metadata } from 'next';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { locales } from '@ehson/shared';
import { languageNames, t, webLocale } from '../lib/i18n';
import './styles.css';

export const metadata: Metadata = {
  title: { default: 'ehson.uz', template: '%s · ehson.uz' },
};

export default async function Layout({ children }: { children: ReactNode }) {
  const locale = await webLocale();
  const copy = t(locale);
  return (
    <html lang={locale}>
      <body>
        <header className="site-header">
          <div className="shell header-inner">
            <Link href="/" className="brand">
              ehson<span>.uz</span>
            </Link>
            <nav aria-label={copy('home')}>
              <Link href="/ehson">{copy('charity')}</Link>
              <Link href="/shaffoflik">{copy('transparency')}</Link>
              <Link href="/zakot">{copy('zakat')}</Link>
              <Link href="/xatm">{copy('khatm')}</Link>
            </nav>
            <form method="post" action="/language" className="languages">
              {locales.map((tag) => (
                <button
                  key={tag}
                  type="submit"
                  name="lang"
                  value={tag}
                  lang={tag}
                  aria-pressed={tag === locale}
                >
                  {languageNames[tag]}
                </button>
              ))}
            </form>
          </div>
        </header>
        <main>{children}</main>
        <footer>
          <div className="shell footer-inner">
            <Link href="/" className="brand">
              ehson<span>.uz</span>
            </Link>
            <p>{copy('platform')}</p>
          </div>
        </footer>
      </body>
    </html>
  );
}
