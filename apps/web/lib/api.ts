import type { CampaignState, Category } from '@ehson/shared';

export interface Campaign {
  id: string;
  title: string;
  purpose: string;
  displayName: string | null;
  state: CampaignState;
  category: Category;
  region: string;
  targetTiyin: string;
  collectedTiyin: string;
  zakatCollectedTiyin: string;
  deadline: string;
  announcedAt: string | null;
  zakatEligible: boolean;
  bakeryOffer?: { unitPriceTiyin: string } | null;
  steps: { step: number }[];
  fund: { name: string; bankAccount: string; contacts: string };
  closingSummary: {
    overshootTiyin: string;
    totalTiyin: string;
    zakatTiyin: string;
    donorCount: number;
  } | null;
}
export interface Totals {
  collectedTiyin: string;
  paidOutTiyin: string;
  zakatTiyin: string;
  zakatPaidOutTiyin: string;
  campaignsHelped: number;
  beneficiariesCount: number;
}
export interface Report {
  id: string;
  type: 'RECEIPT' | 'OUTCOME' | 'PHOTO';
  text: string;
  hasAttachment: boolean;
}

export class ApiError extends Error {
  constructor(readonly status: number) {
    super('API_REQUEST_FAILED');
  }
}

export async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const origin = process.env.API_URL ?? 'http://localhost:3001';
  const response = await fetch(new URL(path, origin), {
    cache: 'no-store',
    signal: AbortSignal.timeout(5000),
    ...init,
  });
  if (!response.ok) throw new ApiError(response.status);
  return response.json() as Promise<T>;
}

export async function maybe<T>(promise: Promise<T>): Promise<T | null> {
  try {
    return await promise;
  } catch {
    return null;
  }
}

export function jsonBody(value: object): RequestInit {
  return {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(value),
  };
}
