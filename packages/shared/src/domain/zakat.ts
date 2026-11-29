export const nisabModes = ['SILVER', 'GOLD', 'LOWER'] as const;
export type NisabMode = (typeof nisabModes)[number];

// TODO: confirm with Muslim Board.
export const defaultNisabMode: NisabMode = 'LOWER';

export interface ZakatInput {
  cashTiyin: bigint;
  bankTiyin: bigint;
  goldGrams: string;
  silverGrams: string;
  tradeGoodsTiyin: bigint;
  receivablesTiyin: bigint;
  debtsDueTiyin: bigint;
  goldPriceTiyinPerGram: bigint;
  silverPriceTiyinPerGram: bigint;
  mode?: NisabMode;
}

function metalValue(grams: string, price: bigint): bigint {
  if (!/^\d{1,12}(?:[.,]\d{1,3})?$/.test(grams))
    throw new RangeError('INVALID_GRAMS');
  const [whole, fraction = ''] = grams.split(/[.,]/);
  const milligrams = BigInt(whole) * 1000n + BigInt(fraction.padEnd(3, '0'));
  return (milligrams * price) / 1000n;
}

export function calculateZakat(input: ZakatInput) {
  const {
    cashTiyin,
    bankTiyin,
    tradeGoodsTiyin,
    receivablesTiyin,
    debtsDueTiyin,
    goldPriceTiyinPerGram,
    silverPriceTiyinPerGram,
    mode = defaultNisabMode,
  } = input;
  if (
    [
      cashTiyin,
      bankTiyin,
      tradeGoodsTiyin,
      receivablesTiyin,
      debtsDueTiyin,
    ].some((value) => value < 0n) ||
    goldPriceTiyinPerGram <= 0n ||
    silverPriceTiyinPerGram <= 0n
  )
    throw new RangeError('INVALID_ZAKAT_AMOUNT');

  const goldTiyin = metalValue(input.goldGrams, goldPriceTiyinPerGram);
  const silverTiyin = metalValue(input.silverGrams, silverPriceTiyinPerGram);
  const goldNisabTiyin = 85n * goldPriceTiyinPerGram;
  const silverNisabTiyin = 595n * silverPriceTiyinPerGram;
  const selectedNisab = {
    GOLD: goldNisabTiyin,
    SILVER: silverNisabTiyin,
    LOWER:
      goldNisabTiyin < silverNisabTiyin ? goldNisabTiyin : silverNisabTiyin,
  };
  const net =
    cashTiyin +
    bankTiyin +
    goldTiyin +
    silverTiyin +
    tradeGoodsTiyin +
    receivablesTiyin -
    debtsDueTiyin;
  const zakatableWealthTiyin = net > 0n ? net : 0n;
  const nisabTiyin = selectedNisab[mode];
  const isObligatory = zakatableWealthTiyin >= nisabTiyin;

  return {
    zakatableWealthTiyin,
    nisabTiyin,
    isObligatory,
    zakatDueTiyin: isObligatory ? zakatableWealthTiyin / 40n : 0n,
    mode,
    breakdown: {
      cashTiyin,
      bankTiyin,
      goldTiyin,
      silverTiyin,
      tradeGoodsTiyin,
      receivablesTiyin,
      debtsDueTiyin,
      goldNisabTiyin,
      silverNisabTiyin,
    },
  };
}
