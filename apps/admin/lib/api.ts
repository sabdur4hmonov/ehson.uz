import { cache } from 'react';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import type { Role } from '@ehson/shared';

export const cookieAccess = 'ehson_admin_access';
export const cookieRefresh = 'ehson_admin_refresh';
export const staffRoles: Role[] = ['ADMIN', 'COMMISSION', 'RELIGIOUS_ADVISOR'];
export type Actor = { id: string; roles: Role[] };
export type Tokens = {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
};

export class ApiError extends Error {
  constructor(readonly status: number) {
    super('API_REQUEST_FAILED');
  }
}

export async function api<T>(
  path: string,
  options: { token?: string; method?: string; data?: object } = {},
): Promise<T> {
  const response = await fetch(
    new URL(path, process.env.API_URL ?? 'http://localhost:3001'),
    {
      cache: 'no-store',
      signal: AbortSignal.timeout(7000),
      method: options.method ?? 'GET',
      headers: {
        ...(options.data === undefined
          ? {}
          : { 'Content-Type': 'application/json' }),
        ...(options.token ? { Authorization: 'Bearer ' + options.token } : {}),
      },
      body:
        options.data === undefined ? undefined : JSON.stringify(options.data),
    },
  );
  if (!response.ok) throw new ApiError(response.status);
  return response.json() as Promise<T>;
}

export const session = cache(async () => {
  const token = (await cookies()).get(cookieAccess)?.value;
  if (!token) return null;
  try {
    const actor = await api<Actor>('/auth/me', { token });
    return actor.roles.some((role) => staffRoles.includes(role))
      ? { actor, token }
      : null;
  } catch {
    return null;
  }
});

export async function requireStaff(roles: Role[] = staffRoles) {
  const authenticated = await session();
  if (!authenticated) redirect('/login');
  if (!authenticated.actor.roles.some((role) => roles.includes(role)))
    redirect('/');
  return authenticated;
}

const cookieOptions = {
  httpOnly: true,
  sameSite: 'strict' as const,
  path: '/',
  secure:
    process.env.NODE_ENV === 'production' &&
    process.env.ADMIN_INSECURE_LOCAL !== 'true',
};
export async function setTokens(tokens: Tokens) {
  const store = await cookies();
  store.set(cookieAccess, tokens.accessToken, {
    ...cookieOptions,
    maxAge: tokens.expiresIn,
  });
  store.set(cookieRefresh, tokens.refreshToken, {
    ...cookieOptions,
    maxAge: 30 * 86400,
  });
}

export async function clearTokens() {
  const store = await cookies();
  store.set(cookieAccess, '', { ...cookieOptions, maxAge: 0 });
  store.set(cookieRefresh, '', { ...cookieOptions, maxAge: 0 });
}

export async function maybe<T>(promise: Promise<T>): Promise<T | null> {
  try {
    return await promise;
  } catch {
    return null;
  }
}
