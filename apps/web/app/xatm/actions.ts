'use server';

import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { api, jsonBody } from '../../lib/api';
import { khatmApi, khatmCookie, khatmPath } from './api';

const field = (form: FormData, key: string) =>
  String(form.get(key) ?? '').trim();
const deadline = (form: FormData) => field(form, 'deadline') + 'T18:59:00.000Z';
const errorPath = (path: string) =>
  path + (path.includes('?') ? '&' : '?') + 'error=1';

export async function requestKhatmCode(form: FormData) {
  try {
    await api('/auth/otp', jsonBody({ phone: field(form, 'phone') }));
  } catch {
    redirect('/xatm?error=1');
  }
  redirect('/xatm?otp=1');
}

export async function khatmLogin(form: FormData) {
  try {
    const result = await api<{ accessToken: string; expiresIn: number }>(
      '/auth/login',
      jsonBody({ phone: field(form, 'phone'), code: field(form, 'code') }),
    );
    (await cookies()).set(khatmCookie, result.accessToken, {
      httpOnly: true,
      sameSite: 'lax',
      secure: process.env.NODE_ENV === 'production',
      path: '/',
      maxAge: result.expiresIn,
    });
  } catch {
    redirect('/xatm?error=1');
  }
  redirect('/xatm');
}

export async function khatmSignOut() {
  (await cookies()).delete(khatmCookie);
  redirect('/xatm');
}

export async function createKhatm(form: FormData) {
  let result: { id: string; inviteCode: string };
  try {
    result = await khatmApi(
      '/khatms',
      jsonBody({
        title: field(form, 'title'),
        intention: field(form, 'intention'),
        visibility: form.get('invite') === 'on' ? 'INVITE' : 'PUBLIC',
        deadline: deadline(form),
      }),
      true,
    );
  } catch {
    redirect('/xatm?error=1');
  }
  redirect(khatmPath(result.id, result.inviteCode));
}

export async function updatePart(
  id: string,
  invite: string,
  juz: number,
  action: 'take' | 'done',
) {
  const path = khatmPath(id, invite);
  if (
    !Number.isInteger(juz) ||
    juz < 1 ||
    juz > 30 ||
    !['take', 'done'].includes(action)
  )
    redirect(errorPath(path));
  try {
    await khatmApi(
      '/khatms/' + encodeURIComponent(id) + `/parts/${juz}/${action}`,
      jsonBody(invite ? { invite } : {}),
      true,
    );
  } catch {
    redirect(errorPath(path));
  }
  redirect(path);
}

export async function nextRound(id: string, invite: string, form: FormData) {
  let result: { id: string; inviteCode: string };
  try {
    result = await khatmApi(
      '/khatms/' + encodeURIComponent(id) + '/rounds',
      jsonBody({ deadline: deadline(form) }),
      true,
    );
  } catch {
    redirect(errorPath(khatmPath(id, invite)));
  }
  redirect(khatmPath(result.id, result.inviteCode));
}

export async function markKhatmNotice(id: string) {
  try {
    await khatmApi(
      '/khatms/notices/' + encodeURIComponent(id) + '/read',
      jsonBody({}),
      true,
    );
  } catch {
    redirect('/xatm?error=1');
  }
  redirect('/xatm');
}
