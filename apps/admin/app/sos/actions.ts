'use server';

import { revalidatePath } from 'next/cache';
import { api, requireStaff } from '../../lib/api';
import type { Result } from '../actions';

export async function reviewSos(
  target: 'report' | 'volunteer',
  id: string,
  _previous: Result,
  form: FormData,
): Promise<Result> {
  const { token } = await requireStaff(['ADMIN']);
  const decision = form.get('decision');
  if (decision !== 'approve' && decision !== 'reject')
    return { state: 'failed' };
  if (target === 'report' && form.get('reviewed') !== 'on')
    return { state: 'failed' };
  const positive = decision === 'approve';
  try {
    const key = encodeURIComponent(id);
    await api(
      target === 'report'
        ? '/sos/abuse/' + key
        : '/sos/volunteers/' + key + '/women-eligibility',
      {
        token,
        method: 'PATCH',
        data:
          target === 'report'
            ? { confirmed: positive }
            : { eligible: positive },
      },
    );
    revalidatePath('/sos');
    return { state: 'saved' };
  } catch {
    return { state: 'failed' };
  }
}
