export const inheritanceHeirs = [
  'husband',
  'wives',
  'father',
  'mother',
  'sons',
  'daughters',
  'fullBrothers',
  'fullSisters',
  'paternalBrothers',
  'paternalSisters',
  'maternalBrothers',
  'maternalSisters',
] as const;

export type InheritanceHeir = (typeof inheritanceHeirs)[number];
export type InheritanceCounts = Partial<Record<InheritanceHeir, number>>;

export interface InheritanceInput {
  netEstateTiyin: bigint;
  heirs: InheritanceCounts;
  otherHeirs: boolean;
}

type Fraction = { numerator: bigint; denominator: bigint };
type Weighted = { heir: InheritanceHeir; weight: number };
const reviewStatus = 'PENDING_EXPERTISE' as const;
const zero = { numerator: 0n, denominator: 1n };
const one = { numerator: 1n, denominator: 1n };
const maximum = { husband: 1, wives: 4, father: 1, mother: 1 };

function fraction(numerator: bigint, denominator: bigint): Fraction {
  let a = numerator < 0n ? -numerator : numerator;
  let b = denominator;
  while (b !== 0n) [a, b] = [b, a % b];
  return { numerator: numerator / a, denominator: denominator / a };
}

function add(left: Fraction, right: Fraction) {
  return fraction(
    left.numerator * right.denominator + right.numerator * left.denominator,
    left.denominator * right.denominator,
  );
}

function proportion(part: Fraction, limit: Fraction, pool: Fraction) {
  return fraction(
    part.numerator * limit.denominator * pool.numerator,
    part.denominator * limit.numerator * pool.denominator,
  );
}

const isHeir = (key: string): key is InheritanceHeir =>
  inheritanceHeirs.some((heir) => heir === key);

// Direct relatives and siblings only. Other cases require a specialist's review.
export function calculateHanafiInheritance({
  netEstateTiyin,
  heirs,
  otherHeirs,
}: InheritanceInput) {
  if (
    netEstateTiyin <= 0n ||
    Object.entries(heirs).some(
      ([key, value]) =>
        !isHeir(key) ||
        !Number.isInteger(value) ||
        value < 0 ||
        value >
          (Object.hasOwn(maximum, key)
            ? maximum[key as keyof typeof maximum]
            : 100),
    ) ||
    (heirs.husband && heirs.wives)
  ) {
    return { ok: false, error: 'INHERITANCE_INVALID', reviewStatus } as const;
  }
  const count = (heir: InheritanceHeir) => heirs[heir] ?? 0;
  const knownHeirs = inheritanceHeirs.filter((heir) => count(heir) > 0);
  if (otherHeirs || !knownHeirs.length)
    return {
      ok: false,
      error: 'INHERITANCE_REVIEW_REQUIRED',
      reviewStatus,
    } as const;

  const shares = new Map<InheritanceHeir, Fraction>();
  const assign = (heir: InheritanceHeir, share: Fraction) =>
    shares.set(heir, add(shares.get(heir) ?? zero, share));
  const sons = count('sons');
  const daughters = count('daughters');
  const hasChildren = sons > 0 || daughters > 0;
  const father = count('father') > 0;
  const spouse = count('husband') ? 'husband' : count('wives') ? 'wives' : null;
  const spouseShare =
    spouse === 'husband'
      ? fraction(1n, hasChildren ? 4n : 2n)
      : spouse === 'wives'
        ? fraction(1n, hasChildren ? 8n : 4n)
        : zero;
  if (spouse) assign(spouse, spouseShare);

  const siblingCount =
    count('fullBrothers') +
    count('fullSisters') +
    count('paternalBrothers') +
    count('paternalSisters') +
    count('maternalBrothers') +
    count('maternalSisters');
  if (count('mother')) {
    if (hasChildren || siblingCount >= 2) {
      assign('mother', fraction(1n, 6n));
    } else if (father && spouse) {
      assign(
        'mother',
        fraction(
          spouseShare.denominator - spouseShare.numerator,
          3n * spouseShare.denominator,
        ),
      );
    } else {
      assign('mother', fraction(1n, 3n));
    }
  }
  if (father && hasChildren) assign('father', fraction(1n, 6n));
  if (daughters && !sons)
    assign('daughters', daughters === 1 ? fraction(1n, 2n) : fraction(2n, 3n));

  const maternal = count('maternalBrothers') + count('maternalSisters');
  if (!father && !hasChildren && maternal) {
    const denominator = BigInt(maternal) * (maternal === 1 ? 6n : 3n);
    for (const heir of ['maternalBrothers', 'maternalSisters'] as const) {
      if (count(heir)) assign(heir, fraction(BigInt(count(heir)), denominator));
    }
  }

  const weighted = (
    male: InheritanceHeir,
    female: InheritanceHeir,
  ): Weighted[] =>
    [
      { heir: male, weight: count(male) * 2 },
      { heir: female, weight: count(female) },
    ].filter(({ weight }) => weight > 0);
  let residuaries: Weighted[] = [];
  if (sons) {
    residuaries = weighted('sons', 'daughters');
  } else if (father) {
    residuaries = [{ heir: 'father', weight: 1 }];
  } else {
    const fullSisters = count('fullSisters');
    const paternalSisters = count('paternalSisters');
    if (count('fullBrothers') || (fullSisters && daughters)) {
      residuaries = weighted('fullBrothers', 'fullSisters');
    } else {
      if (fullSisters)
        assign(
          'fullSisters',
          fullSisters === 1 ? fraction(1n, 2n) : fraction(2n, 3n),
        );
      if (count('paternalBrothers') || (paternalSisters && daughters)) {
        residuaries = weighted('paternalBrothers', 'paternalSisters');
      } else if (paternalSisters && fullSisters < 2) {
        const share =
          fullSisters === 1
            ? fraction(1n, 6n)
            : paternalSisters === 1
              ? fraction(1n, 2n)
              : fraction(2n, 3n);
        assign('paternalSisters', share);
      }
    }
  }

  const fixed = [...shares.values()].reduce(add, zero);
  const remainder = fraction(
    fixed.denominator - fixed.numerator,
    fixed.denominator,
  );
  let undistributed = zero;
  let adjustment: 'AWL' | 'RADD' | 'NONE' = 'NONE';
  if (remainder.numerator < 0n) {
    adjustment = 'AWL';
    for (const [heir, share] of shares)
      shares.set(heir, proportion(share, fixed, one));
  } else if (remainder.numerator > 0n && residuaries.length) {
    const weight = BigInt(
      residuaries.reduce((sum, item) => sum + item.weight, 0),
    );
    for (const item of residuaries) {
      assign(
        item.heir,
        fraction(
          remainder.numerator * BigInt(item.weight),
          remainder.denominator * weight,
        ),
      );
    }
  } else if (remainder.numerator > 0n) {
    const returnable = [...shares].filter(([heir]) => heir !== spouse);
    const subtotal = returnable.map(([, share]) => share).reduce(add, zero);
    if (subtotal.numerator === 0n) {
      undistributed = remainder;
    } else {
      adjustment = 'RADD';
      for (const [heir, share] of returnable)
        assign(heir, proportion(share, subtotal, remainder));
    }
  }

  const groups = [
    ...knownHeirs.map((heir) => ({
      heir,
      count: count(heir),
      share: shares.get(heir) ?? zero,
    })),
    { heir: null, count: 1, share: undistributed },
  ].map((group) => {
    const scaled = group.share.numerator * netEstateTiyin;
    return {
      ...group,
      amountTiyin: scaled / group.share.denominator,
      remainders: scaled % group.share.denominator,
    };
  });

  let remainingTiyin =
    netEstateTiyin - groups.reduce((sum, group) => sum + group.amountTiyin, 0n);
  // Compare fractional remainders without converting to floating point.
  const ranked = [...groups].sort((left, right) => {
    const delta =
      right.remainders * left.share.denominator -
      left.remainders * right.share.denominator;
    return delta > 0n ? 1 : delta < 0n ? -1 : 0;
  });
  for (const group of ranked) {
    if (remainingTiyin === 0n) break;
    group.amountTiyin += 1n;
    remainingTiyin -= 1n;
  }
  const distributed = groups.flatMap(
    ({ heir, count: people, share, amountTiyin }) =>
      heir === null
        ? []
        : [
            {
              heir,
              count: people,
              share,
              amountTiyin,
              perPersonTiyin: amountTiyin / BigInt(people),
              extraTiyinRecipients: Number(amountTiyin % BigInt(people)),
            },
          ],
  );
  return {
    ok: true,
    reviewStatus,
    adjustment,
    heirs: distributed,
    requiresExpertReview: undistributed.numerator > 0n,
    undistributedTiyin: groups.at(-1)!.amountTiyin,
  } as const;
}
