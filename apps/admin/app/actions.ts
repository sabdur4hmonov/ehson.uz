'use server';

import {
  campaignStates,
  locales,
  registryStatuses,
  type Role,
} from '@ehson/shared';
import { cookies } from 'next/headers';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import {
  Actor,
  api,
  clearTokens,
  cookieRefresh,
  requireStaff,
  setTokens,
  staffRoles,
  type Tokens,
} from '../lib/api';

export type Result = { state?: 'saved' | 'failed' | 'otpSent' | 'onlyRoles' };

export async function configureLanguage(form: FormData) {
  const locale = locales.find((tag) => form.get('locale') === tag);
  if (locale)
    (await cookies()).set('ehson_admin_locale', locale, {
      httpOnly: true,
      sameSite: 'lax',
      path: '/',
      maxAge: 31_536_000,
    });
}

const field = (form: FormData, key: string) =>
  String(form.get(key) ?? '').trim();
const checked = (form: FormData, key: string) => form.get(key) === 'on';

export async function otp(_previous: Result, form: FormData): Promise<Result> {
  const phone = field(form, 'phone');
  if (!/^\+998\d{9}$/.test(phone)) return { state: 'failed' };
  try {
    await api('/auth/otp', { method: 'POST', data: { phone } });
    return { state: 'otpSent' };
  } catch {
    return { state: 'failed' };
  }
}

async function acceptTokens(tokens: Tokens) {
  const actor = await api<Actor>('/auth/me', { token: tokens.accessToken });
  if (!actor.roles.some((role) => staffRoles.includes(role))) {
    await api('/auth/revoke', {
      method: 'POST',
      data: { refreshToken: tokens.refreshToken },
    });
    return false;
  }
  await setTokens(tokens);
  return true;
}

export async function login(
  _previous: Result,
  form: FormData,
): Promise<Result> {
  const phone = field(form, 'phone');
  const code = field(form, 'code');
  if (!/^\+998\d{9}$/.test(phone) || !/^\d{6}$/.test(code))
    return { state: 'failed' };
  try {
    const tokens = await api<Tokens>('/auth/login', {
      method: 'POST',
      data: { phone, code },
    });
    if (!(await acceptTokens(tokens))) return { state: 'onlyRoles' };
  } catch {
    return { state: 'failed' };
  }
  redirect('/');
}

export async function renew(): Promise<void> {
  const refreshToken = (await cookies()).get(cookieRefresh)?.value;
  if (!refreshToken) redirect('/login');
  try {
    const tokens = await api<Tokens>('/auth/refresh', {
      method: 'POST',
      data: { refreshToken },
    });
    if (!(await acceptTokens(tokens))) await clearTokens();
  } catch {
    await clearTokens();
  }
  redirect('/');
}

export async function logout() {
  const refreshToken = (await cookies()).get(cookieRefresh)?.value;
  await clearTokens();
  if (refreshToken) {
    try {
      await api('/auth/revoke', { method: 'POST', data: { refreshToken } });
    } catch {
      /* Keep the browser signed out if the local API is unavailable. */
    }
  }
  redirect('/login');
}

type Command =
  | 'donationResolve'
  | 'step'
  | 'vote'
  | 'eligibility'
  | 'transition'
  | 'document'
  | 'documentVerify'
  | 'report'
  | 'reportPublish'
  | 'payout'
  | 'payoutApprove'
  | 'payoutSent'
  | 'assignPayee';
type Upload = { url: string; headers: Record<string, string> };
const reviewers: Role[] = ['COMMISSION', 'RELIGIOUS_ADVISOR'];
const uploadTypes = ['application/pdf', 'image/png', 'image/jpeg'];

function selectedFile(form: FormData) {
  const file = form.get('file');
  if (!(file instanceof File) || !file.size) return null;
  if (!uploadTypes.includes(file.type) || file.size > 10 * 1024 * 1024)
    throw new Error('INVALID_FILE');
  return file;
}

async function pushFile(target: Upload, file: File) {
  const response = await fetch(target.url, {
    method: 'PUT',
    headers: target.headers,
    body: file,
    redirect: 'error',
    signal: AbortSignal.timeout(20_000),
  });
  if (!response.ok) throw new Error('UPLOAD_FAILED');
}

export async function reviewAction(
  command: Command,
  entityId: string,
  _previous: Result,
  form: FormData,
): Promise<Result> {
  const restricted = [
    'donationResolve',
    'report',
    'reportPublish',
    'payout',
    'payoutApprove',
    'payoutSent',
    'assignPayee',
  ];
  const roles: Role[] = restricted.includes(command)
    ? ['ADMIN']
    : command === 'vote'
      ? reviewers
      : command === 'eligibility'
        ? ['RELIGIOUS_ADVISOR']
        : staffRoles;
  const { token } = await requireStaff(roles);
  const id = encodeURIComponent(entityId);
  const post = <T>(path: string, data?: object) =>
    api<T>(path, { method: 'POST', data, token });
  const patch = (path: string, data: object) =>
    api(path, { method: 'PATCH', data, token });
  try {
    switch (command) {
      case 'donationResolve':
        await post('/donations/' + id + '/resolve', {
          action: field(form, 'action'),
          targetCampaignId: field(form, 'targetCampaignId') || undefined,
        });
        break;
      case 'step':
        await post('/verification/' + id + '/steps', {
          step: Number(field(form, 'step')),
          result: checked(form, 'result'),
          note: field(form, 'note') || undefined,
          lat: field(form, 'lat') ? Number(field(form, 'lat')) : undefined,
          lng: field(form, 'lng') ? Number(field(form, 'lng')) : undefined,
        });
        break;
      case 'vote':
        await post('/verification/' + id + '/votes', {
          approved: field(form, 'approved') === 'true',
        });
        break;
      case 'eligibility':
        await patch('/verification/' + id + '/zakat', {
          zakatEligible: checked(form, 'zakatEligible'),
        });
        break;
      case 'transition': {
        const to = campaignStates.find((state) => state === field(form, 'to'));
        const registryStatus = registryStatuses.find(
          (status) => status === field(form, 'registryStatus'),
        );
        if (!to) return { state: 'failed' };
        await post('/campaigns/' + id + '/transition', {
          to,
          registryStatus,
          reason: field(form, 'reason') || undefined,
        });
        break;
      }
      case 'document': {
        const file = selectedFile(form);
        if (!file) return { state: 'failed' };
        const response = await post<Upload>(
          '/verification/' + id + '/documents',
          {
            type: field(form, 'type'),
            contentType: file.type,
            contentLength: file.size,
          },
        );
        await pushFile(response, file);
        break;
      }
      case 'documentVerify':
        await patch('/verification/documents/' + id, {
          verified: field(form, 'verified') === 'true',
        });
        break;
      case 'report': {
        const file = selectedFile(form);
        const result = await post<{ upload: Upload | null }>(
          '/reports/campaign/' + id,
          {
            type: field(form, 'type'),
            text: field(form, 'text'),
            contentType: file?.type,
            contentLength: file?.size,
          },
        );
        if (file && result.upload) await pushFile(result.upload, file);
        break;
      }
      case 'reportPublish':
        await post('/reports/' + id + '/publish');
        break;
      case 'assignPayee':
        await patch('/campaigns/' + id + '/payee', {
          payeeId: field(form, 'payeeId'),
        });
        break;
      case 'payout':
        await post('/payouts', {
          campaignId: field(form, 'campaignId'),
          amountTiyin: field(form, 'amount'),
          zakatTiyin: field(form, 'zakat') || '0',
        });
        break;
      case 'payoutApprove':
        await post('/payouts/' + id + '/approve');
        break;
      case 'payoutSent':
        await post('/payouts/' + id + '/sent');
        break;
    }
    revalidatePath('/', 'layout');
    return { state: 'saved' };
  } catch {
    return { state: 'failed' };
  }
}

const catalogs = ['funds', 'payees', 'mosques'] as const;
export type Catalog = (typeof catalogs)[number];

export async function catalogAction(
  catalog: Catalog,
  id: string,
  remove: boolean,
  _previous: Result,
  form: FormData,
): Promise<Result> {
  const { token } = await requireStaff(['ADMIN']);
  if (!catalogs.includes(catalog)) return { state: 'failed' };
  const path = '/' + catalog + (id ? '/' + encodeURIComponent(id) : '');
  const name = field(form, 'name');
  const optional = (key: string) => field(form, key) || null;
  let data: object | undefined;
  if (!remove) {
    if (catalog === 'funds')
      data = {
        name,
        legalId: field(form, 'legalId'),
        bankAccount: field(form, 'bankAccount'),
        contacts: field(form, 'contacts'),
      };
    if (catalog === 'payees')
      data = {
        name,
        type: field(form, 'type'),
        bankAccount: field(form, 'bankAccount'),
        contactUserId: optional('contactUserId'),
      };
    if (catalog === 'mosques')
      data = {
        name,
        address: field(form, 'address'),
        region: field(form, 'region'),
        district: field(form, 'district'),
        source: field(form, 'source'),
        lat: field(form, 'lat') ? Number(field(form, 'lat')) : null,
        lng: field(form, 'lng') ? Number(field(form, 'lng')) : null,
        jumaTime: optional('jumaTime'),
        imam: optional('imam'),
        womenSection: checked(form, 'womenSection'),
        wudu: checked(form, 'wudu'),
        parking: checked(form, 'parking'),
        accessible: checked(form, 'accessible'),
      };
  }
  try {
    await api(path, {
      method: remove ? 'DELETE' : id ? 'PUT' : 'POST',
      data,
      token,
    });
    revalidatePath('/' + catalog);
    return { state: 'saved' };
  } catch {
    return { state: 'failed' };
  }
}
