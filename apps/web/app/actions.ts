'use server';

import { redirect } from 'next/navigation';
import {
  donationTypes,
  locales,
  nisabModes,
  somToTiyin,
  type Locale,
} from '@ehson/shared';
import { api, jsonBody } from '../lib/api';

export type FormResult = {
  error?: 'invalid' | 'failed';
  data?: {
    nisabTiyin: string;
    zakatableWealthTiyin: string;
    zakatDueTiyin: string;
    prices: { source: string };
  };
};

export async function startDonation(
  id: string,
  locale: Locale,
  unitPriceTiyin: string | undefined,
  _state: FormResult,
  form: FormData,
): Promise<FormResult> {
  return checkout(id, locale, form, unitPriceTiyin);
}

export async function startTelegramDonation(
  id: string,
  locale: Locale,
  unitPriceTiyin: string | undefined,
  initData: string,
  _state: FormResult,
  form: FormData,
): Promise<FormResult> {
  if (!initData || initData.length > 8192) return { error: 'invalid' };
  return checkout(id, locale, form, unitPriceTiyin, initData);
}

async function checkout(
  id: string,
  locale: Locale,
  form: FormData,
  unitPriceTiyin?: string,
  initData?: string,
): Promise<FormResult> {
  let amountTiyin: bigint;
  try {
    if (unitPriceTiyin) {
      const quantity = String(form.get('quantity') ?? '');
      if (!/^[1-9]\d{0,5}$/.test(quantity)) return { error: 'invalid' };
      amountTiyin = BigInt(unitPriceTiyin) * BigInt(quantity);
    } else {
      amountTiyin = somToTiyin(String(form.get('amount') ?? ''));
    }
  } catch {
    return { error: 'invalid' };
  }
  const type = unitPriceTiyin
    ? 'SADAQA'
    : donationTypes.find((value) => value === form.get('type'));
  if (
    !type ||
    amountTiyin < 100000n ||
    amountTiyin.toString().length > 16 ||
    !locales.includes(locale)
  )
    return { error: 'invalid' };
  let url: URL;
  try {
    const result = await api<{ paymentUrl: string }>(
      initData === undefined ? '/donations' : '/telegram/donations',
      jsonBody({
        campaignId: id,
        type,
        amountTiyin: amountTiyin.toString(),
        anonymous: form.get('anonymous') === 'on',
        ...(initData === undefined ? {} : { initData }),
      }),
    );
    url = new URL(result.paymentUrl);
    if (!['http:', 'https:'].includes(url.protocol)) return { error: 'failed' };
  } catch {
    return { error: 'failed' };
  }
  url.searchParams.set('lang', locale);
  redirect(url.toString());
}

export async function calculate(
  _state: FormResult,
  form: FormData,
): Promise<FormResult> {
  const som = (key: string) =>
    somToTiyin(String(form.get(key) ?? '').trim() || '0').toString();
  const gram = (key: string) => String(form.get(key) ?? '').trim() || '0';
  const goldGrams = gram('gold');
  const silverGrams = gram('silver');
  const mode = nisabModes.find((value) => value === form.get('mode'));
  const pattern = /^\d{1,12}(?:[.,]\d{1,3})?$/;
  if (!mode || !pattern.test(goldGrams) || !pattern.test(silverGrams))
    return { error: 'invalid' };
  let payload;
  try {
    payload = {
      mode,
      goldGrams,
      silverGrams,
      cashTiyin: som('cash'),
      bankTiyin: som('bank'),
      tradeGoodsTiyin: som('goods'),
      receivablesTiyin: som('receivables'),
      debtsDueTiyin: som('debts'),
    };
  } catch {
    return { error: 'invalid' };
  }
  try {
    return { data: await api('/zakat/calculate', jsonBody(payload)) };
  } catch {
    return { error: 'failed' };
  }
}
