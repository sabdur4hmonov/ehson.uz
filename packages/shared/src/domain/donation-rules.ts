import type { CampaignState, DonationType } from '../types';
import { TIYIN_PER_SOM } from './money';

export const MIN_DONATION_TIYIN = 1000n * TIYIN_PER_SOM;

interface DonationInput {
  state: CampaignState;
  zakatEligible: boolean;
  amountTiyin: bigint;
  type: DonationType;
  anonymous?: boolean;
}

export type DonationDecision =
  | { ok: true; anonymous: boolean }
  | {
      ok: false;
      error: 'COLLECTION_CLOSED' | 'ZAKAT_INELIGIBLE' | 'AMOUNT_TOO_SMALL';
    };

export function validateDonation(input: DonationInput): DonationDecision {
  if (input.state !== 'COLLECTING')
    return { ok: false, error: 'COLLECTION_CLOSED' };
  if (input.type === 'ZAKAT' && !input.zakatEligible)
    return { ok: false, error: 'ZAKAT_INELIGIBLE' };
  if (input.amountTiyin < MIN_DONATION_TIYIN)
    return { ok: false, error: 'AMOUNT_TOO_SMALL' };
  return { ok: true, anonymous: input.anonymous ?? true };
}
