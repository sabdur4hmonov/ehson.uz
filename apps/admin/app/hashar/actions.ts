'use server';

import { revalidatePath } from 'next/cache';
import { api, requireStaff } from '../../lib/api';
import type { Result } from '../actions';

const field = (form: FormData, name: string) =>
  String(form.get(name) ?? '').trim();

export async function createHashar(
  _previous: Result,
  form: FormData,
): Promise<Result> {
  const { token } = await requireStaff(['ADMIN']);
  const startsAt = field(form, 'startsAt');
  const endsAt = field(form, 'endsAt');
  if (
    ![startsAt, endsAt].every((value) =>
      /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value),
    )
  )
    return { state: 'failed' };
  const lat = field(form, 'lat');
  const lng = field(form, 'lng');
  if (!lat || !lng) return { state: 'failed' };
  try {
    await api('/hashar', {
      token,
      method: 'POST',
      data: {
        title: field(form, 'title'),
        description: field(form, 'description'),
        locationName: field(form, 'locationName'),
        organizerName: field(form, 'organizerName'),
        lat: Number(lat),
        lng: Number(lng),
        slots: Number(field(form, 'slots')),
        startsAt: startsAt + ':00+05:00',
        endsAt: endsAt + ':00+05:00',
        requiredSkills: form.getAll('skills'),
      },
    });
    revalidatePath('/hashar');
    return { state: 'saved' };
  } catch {
    return { state: 'failed' };
  }
}

export async function moderateHashar(
  id: string,
  _previous: Result,
  form: FormData,
): Promise<Result> {
  const { token } = await requireStaff(['ADMIN']);
  const status = field(form, 'status');
  if (!['PUBLISHED', 'REJECTED', 'CANCELLED'].includes(status))
    return { state: 'failed' };
  try {
    await api('/hashar/staff/' + encodeURIComponent(id), {
      token,
      method: 'PATCH',
      data: { status },
    });
    revalidatePath('/hashar');
    return { state: 'saved' };
  } catch {
    return { state: 'failed' };
  }
}
