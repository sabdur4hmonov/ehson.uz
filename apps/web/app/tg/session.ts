'use server';

import { api, jsonBody } from '../../lib/api';

export async function telegramSession(initData: string) {
  if (!initData || initData.length > 8192) return null;
  try {
    const value = await api<{ linked: boolean }>(
      '/telegram/session',
      jsonBody({ initData }),
    );
    return value.linked;
  } catch {
    return null;
  }
}
