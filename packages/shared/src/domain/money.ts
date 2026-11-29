import type { Locale } from '../types';

export const TIYIN_PER_SOM = 100n;
const currencyLabels: Record<Locale, string> = {
  'uz-Latn': "so'm",
  'uz-Cyrl': 'сўм',
  ru: 'сум',
};

export function formatMoney(tiyin: bigint, locale: Locale): string {
  const amount = tiyin < 0n ? -tiyin : tiyin;
  const sums = (amount / TIYIN_PER_SOM)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  const fraction = amount % TIYIN_PER_SOM;
  const decimal = fraction ? ',' + fraction.toString().padStart(2, '0') : '';
  return (
    (tiyin < 0n ? '−' : '') + sums + decimal + ' ' + currencyLabels[locale]
  );
}

export function somToTiyin(som: string): bigint {
  if (!/^\d{1,16}(?:[.,]\d{1,2})?$/.test(som))
    throw new RangeError('INVALID_SOM_AMOUNT');
  const [whole, fraction = ''] = som.split(/[.,]/);
  return BigInt(whole) * TIYIN_PER_SOM + BigInt(fraction.padEnd(2, '0'));
}
