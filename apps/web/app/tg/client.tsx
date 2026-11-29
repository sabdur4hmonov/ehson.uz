'use client';

import Script from 'next/script';
import {
  createContext,
  useContext,
  useEffect,
  useState,
  type ComponentProps,
  type ReactNode,
} from 'react';
import { Donate } from '../forms';
import { telegramSession } from './session';

type TelegramWindow = Window & {
  Telegram?: { WebApp: { initData: string; ready(): void } };
};
const TelegramData = createContext('');

export function TelegramClient({ children }: { children: ReactNode }) {
  const [data, setData] = useState('');
  return (
    <TelegramData.Provider value={data}>
      <Script
        src="https://telegram.org/js/telegram-web-app.js"
        onReady={() => {
          const app = (window as TelegramWindow).Telegram?.WebApp;
          app?.ready();
          if (app?.initData) setData(app.initData);
        }}
      />
      {children}
    </TelegramData.Provider>
  );
}

export function TelegramDonate({
  botName,
  message,
  ...donate
}: ComponentProps<typeof Donate> & {
  botName?: string;
  message: { open: string; link: string; button: string; reopen: string };
}) {
  const data = useContext(TelegramData);
  const [verified, setVerified] = useState<{
    data: string;
    linked: boolean | null;
  }>();
  useEffect(() => {
    if (!data) return;
    let active = true;
    void telegramSession(data).then(
      (linked) => {
        if (active) setVerified({ data, linked });
      },
      () => {
        if (active) setVerified({ data, linked: null });
      },
    );
    return () => {
      active = false;
    };
  }, [data]);
  if (!data) return <p>{message.open}</p>;
  if (verified?.data !== data) return null;
  if (verified.linked === null) return <p>{message.reopen}</p>;
  if (!verified.linked)
    return (
      <>
        <p>{message.link}</p>
        {botName && (
          <a href={`https://t.me/${botName}?start=link`} className="button">
            {message.button}
          </a>
        )}
      </>
    );
  return <Donate {...donate} telegramInitData={data} />;
}
