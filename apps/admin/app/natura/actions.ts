'use server';

import { revalidatePath } from 'next/cache';
import { api, requireStaff } from '../../lib/api';
import type { Result } from '../actions';

export async function updateNatura(
  mode: 'review' | 'assign' | 'reassign' | 'cancel',
  id: string,
  _previous: Result,
  form: FormData,
): Promise<Result> {
  const { token } = await requireStaff(['ADMIN']);
  const field = (name: string) => String(form.get(name) ?? '').trim();
  const target = '/natura/staff/deliveries/' + encodeURIComponent(id);
  try {
    if (mode === 'review') {
      const decision = field('decision');
      if (!['approve', 'reject'].includes(decision)) return { state: 'failed' };
      await api('/natura/staff/listings/' + encodeURIComponent(id), {
        token,
        method: 'PATCH',
        data: { approved: decision === 'approve' },
      });
    } else if (mode === 'assign') {
      await api('/natura/staff/deliveries', {
        token,
        method: 'POST',
        data: {
          offerId: field('offerId'),
          requestId: field('requestId'),
          volunteerId: field('volunteerId'),
          quantity: Number(field('quantity')),
          pickupSite: field('pickupSite'),
          deliverySite: field('deliverySite'),
        },
      });
    } else if (mode === 'reassign') {
      await api(target, {
        token,
        method: 'PATCH',
        data: { volunteerId: field('volunteerId') },
      });
    } else {
      await api(target + '/cancel', { token, method: 'POST' });
    }
    revalidatePath('/natura');
    return { state: 'saved' };
  } catch {
    return { state: 'failed' };
  }
}
