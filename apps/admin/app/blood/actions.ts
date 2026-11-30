'use server';

import { revalidatePath } from 'next/cache';
import { api, requireStaff } from '../../lib/api';
import type { Result } from '../actions';

export async function verifyBloodHospital(
  _previous: Result,
  form: FormData,
): Promise<Result> {
  const { token } = await requireStaff(['ADMIN']);
  const field = (key: string) => String(form.get(key) ?? '').trim();
  const lat = field('lat');
  const lng = field('lng');
  if (!lat || !lng || form.get('verified') !== 'on') return { state: 'failed' };
  try {
    await api('/blood/staff/hospitals', {
      token,
      method: 'POST',
      data: {
        payeeId: field('payeeId'),
        locationName: field('locationName'),
        lat: Number(lat),
        lng: Number(lng),
        licenseVerified: true,
      },
    });
    revalidatePath('/blood');
    return { state: 'saved' };
  } catch {
    return { state: 'failed' };
  }
}

export async function activateBloodHospital(
  id: string,
  active: boolean,
): Promise<Result> {
  const { token } = await requireStaff(['ADMIN']);
  try {
    await api('/blood/staff/hospitals/' + encodeURIComponent(id), {
      token,
      method: 'PATCH',
      data: { active },
    });
    revalidatePath('/blood');
    return { state: 'saved' };
  } catch {
    return { state: 'failed' };
  }
}
