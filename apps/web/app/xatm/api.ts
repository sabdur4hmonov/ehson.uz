import { cookies } from 'next/headers';
import { api } from '../../lib/api';

export const khatmCookie = 'ehson_worship_access';

export type KhatmSummary = {
  id: string;
  title: string;
  intention: string;
  deadline: string;
};
export type KhatmDetail = KhatmSummary & {
  visibility: 'PUBLIC' | 'INVITE';
  completedAt: string | null;
  owner: boolean;
  inviteCode?: string;
  nextId?: string;
  readingUrl: string | null;
  reviewStatus: 'PENDING_EXPERTISE' | null;
  parts: { juz: number; status: 'FREE' | 'TAKEN' | 'DONE'; mine: boolean }[];
};
export type Notice = { khatmId: string; khatm: { title: string } };

export async function khatmAccess() {
  return (await cookies()).get(khatmCookie)?.value;
}

export async function khatmApi<T>(
  path: string,
  init?: RequestInit,
  requireAccount = false,
): Promise<T> {
  const token = await khatmAccess();
  if (requireAccount && !token) throw new Error('Account required');
  const headers = new Headers(init?.headers);
  if (token) headers.set('Authorization', 'Bearer ' + token);
  return api<T>(path, {
    ...init,
    headers,
  });
}

export function khatmPath(id: string, invite?: string) {
  const suffix =
    invite && /^[A-Za-z0-9_-]{32}$/.test(invite)
      ? '?' + new URLSearchParams({ invite })
      : '';
  return '/xatm/' + encodeURIComponent(id) + suffix;
}
