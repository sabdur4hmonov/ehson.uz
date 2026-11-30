'use server';

import { somToTiyin } from '@ehson/shared';
import { revalidatePath } from 'next/cache';
import { api, requireStaff } from '../../lib/api';
import type { Result } from '../actions';

export async function updateBakery(
  action: 'create' | 'activate' | 'pause' | 'settle',
  id: string,
  _previous: Result,
  form: FormData,
): Promise<Result> {
  const { token } = await requireStaff(['ADMIN']);
  const field = (name: string) => String(form.get(name) ?? '').trim();
  const path = '/bakery/staff/offers';
  const offer = path + '/' + encodeURIComponent(id);
  try {
    switch (action) {
      case 'create':
        await api(path, {
          token,
          method: 'POST',
          data: {
            campaignId: field('campaignId'),
            itemName: field('itemName'),
            unitPriceTiyin: somToTiyin(field('unitPrice')).toString(),
          },
        });
        break;
      case 'settle':
        await api(offer + '/settlements', {
          token,
          method: 'POST',
          data: { month: field('month') },
        });
        revalidatePath('/payouts');
        break;
      case 'activate':
      case 'pause':
        await api(offer, {
          token,
          method: 'PATCH',
          data: { active: action === 'activate' },
        });
        break;
    }
    revalidatePath('/bakery');
    return { state: 'saved' };
  } catch {
    return { state: 'failed' };
  }
}
