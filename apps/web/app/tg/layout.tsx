import Link from 'next/link';
import type { ReactNode } from 'react';
import { t, webLocale } from '../../lib/i18n';
import { TelegramClient } from './client';

export default async function TelegramLayout({
  children,
}: {
  children: ReactNode;
}) {
  const copy = t(await webLocale());
  return (
    <TelegramClient>
      <nav className="shell flex gap-6 pt-4" aria-label="Telegram">
        <Link href="/tg">{copy('charity')}</Link>
        <Link href="/tg/zakot">{copy('zakat')}</Link>
      </nav>
      {children}
    </TelegramClient>
  );
}
