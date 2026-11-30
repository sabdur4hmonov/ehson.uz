import {
  calculateHanafiInheritance,
  type InheritanceCounts,
  type InheritanceHeir,
} from './inheritance';

function calculate(heirs: InheritanceCounts, netEstateTiyin = 25200n) {
  const result = calculateHanafiInheritance({
    heirs,
    netEstateTiyin,
    otherHeirs: false,
  });
  if (!result.ok) throw new Error(result.error);
  return result;
}

function shares(heirs: InheritanceCounts) {
  return Object.fromEntries(
    calculate(heirs).heirs.map(({ heir, share }) => [
      heir,
      `${share.numerator}/${share.denominator}`,
    ]),
  ) as Partial<Record<InheritanceHeir, string>>;
}

test('shares the residue between sons and daughters by their weights', () => {
  expect(shares({ sons: 2, daughters: 2 })).toEqual({
    sons: '2/3',
    daughters: '1/3',
  });
});

test('combines fixed spouse and parents with the children receiving the remainder', () => {
  expect(
    shares({ wives: 1, father: 1, mother: 1, sons: 1, daughters: 1 }),
  ).toEqual({
    wives: '1/8',
    father: '1/6',
    mother: '1/6',
    sons: '13/36',
    daughters: '13/72',
  });
});

test('adds the residue to the father when the only direct child is a daughter', () => {
  expect(shares({ father: 1, daughters: 1 })).toEqual({
    father: '1/2',
    daughters: '1/2',
  });
});

test('reduces fixed shares proportionally under awl', () => {
  const heirs = { husband: 1, father: 1, mother: 1, daughters: 2 };
  expect(calculate(heirs).adjustment).toBe('AWL');
  expect(shares(heirs)).toEqual({
    husband: '1/5',
    father: '2/15',
    mother: '2/15',
    daughters: '8/15',
  });
});

test('uses one third of the residue for the mother in both spouse-and-parents cases', () => {
  expect(shares({ husband: 1, father: 1, mother: 1 })).toEqual({
    husband: '1/2',
    father: '1/3',
    mother: '1/6',
  });
  expect(shares({ wives: 1, father: 1, mother: 1 })).toEqual({
    wives: '1/4',
    father: '1/2',
    mother: '1/4',
  });
});

test('counts siblings for the mother even when the father excludes their shares', () => {
  expect(
    shares({
      wives: 1,
      father: 1,
      mother: 1,
      fullBrothers: 1,
      paternalSisters: 1,
    }),
  ).toEqual({
    wives: '1/4',
    father: '7/12',
    mother: '1/6',
    fullBrothers: '0/1',
    paternalSisters: '0/1',
  });
});

test('gives half-sisters the complement to two thirds after a full sister', () => {
  expect(shares({ husband: 1, fullSisters: 1, paternalSisters: 1 })).toEqual({
    husband: '3/7',
    fullSisters: '3/7',
    paternalSisters: '1/7',
  });
});

test('excludes paternal sisters with two full sisters unless a paternal brother makes them residuaries', () => {
  expect(shares({ fullSisters: 2, paternalSisters: 1 })).toEqual({
    fullSisters: '1/1',
    paternalSisters: '0/1',
  });
  expect(
    shares({ fullSisters: 2, paternalBrothers: 1, paternalSisters: 1 }),
  ).toEqual({
    fullSisters: '2/3',
    paternalBrothers: '2/9',
    paternalSisters: '1/9',
  });
});

test('gives the residue to a full sister alongside a daughter', () => {
  expect(shares({ daughters: 1, fullSisters: 1, paternalBrothers: 1 })).toEqual(
    {
      daughters: '1/2',
      fullSisters: '1/2',
      paternalBrothers: '0/1',
    },
  );
});

test('splits the maternal sibling share equally and excludes them when there is a direct child', () => {
  expect(
    shares({ fullBrothers: 1, maternalBrothers: 1, maternalSisters: 1 }),
  ).toEqual({
    fullBrothers: '2/3',
    maternalBrothers: '1/6',
    maternalSisters: '1/6',
  });
  expect(shares({ daughters: 1, maternalSisters: 1 })).toEqual({
    daughters: '1/1',
    maternalSisters: '0/1',
  });
});

test('keeps the full brother without residue in the shared case', () => {
  expect(
    shares({ husband: 1, mother: 1, fullBrothers: 1, maternalSisters: 2 }),
  ).toEqual({
    husband: '1/2',
    mother: '1/6',
    fullBrothers: '0/1',
    maternalSisters: '1/3',
  });
});

test('returns surplus under radd without increasing the spouse share', () => {
  expect(calculate({ wives: 2, daughters: 1 }).adjustment).toBe('RADD');
  expect(shares({ wives: 2, daughters: 1 })).toEqual({
    wives: '1/8',
    daughters: '7/8',
  });
  expect(shares({ mother: 1, daughters: 1 })).toEqual({
    mother: '1/4',
    daughters: '3/4',
  });
});

test('leaves the unallocated residue for review with a spouse alone', () => {
  expect(calculate({ wives: 1 }, 100n)).toMatchObject({
    reviewStatus: 'PENDING_EXPERTISE',
    requiresExpertReview: true,
    undistributedTiyin: 75n,
  });
  expect(calculate({ husband: 1 }, 1n).requiresExpertReview).toBe(true);
});

test('rejects invalid family counts and refers unlisted or missing heirs to review', () => {
  for (const heirs of [
    { wives: 5 },
    { husband: 1, wives: 1 },
    { daughters: -1 },
    { sons: 1.5 },
  ]) {
    expect(
      calculateHanafiInheritance({
        heirs,
        netEstateTiyin: 5n,
        otherHeirs: false,
      }),
    ).toMatchObject({ ok: false, error: 'INHERITANCE_INVALID' });
  }
  expect(
    calculateHanafiInheritance({
      heirs: {},
      netEstateTiyin: 10n,
      otherHeirs: false,
    }),
  ).toMatchObject({ ok: false, error: 'INHERITANCE_REVIEW_REQUIRED' });
  expect(
    calculateHanafiInheritance({
      heirs: { sons: 1 },
      netEstateTiyin: 10n,
      otherHeirs: true,
    }),
  ).toMatchObject({ ok: false, error: 'INHERITANCE_REVIEW_REQUIRED' });
});

test('allocates every tiyin exactly, including the per-person remainder', () => {
  for (const estate of [1n, 7n, 103n, 9223372036854775807n]) {
    const result = calculate(
      { wives: 3, father: 1, mother: 1, daughters: 4 },
      estate,
    );
    expect(
      result.heirs.reduce(
        (sum, entry) => sum + entry.amountTiyin,
        result.undistributedTiyin,
      ),
    ).toBe(estate);
    for (const row of result.heirs) {
      expect(
        row.perPersonTiyin * BigInt(row.count) +
          BigInt(row.extraTiyinRecipients),
      ).toBe(row.amountTiyin);
      expect(row.extraTiyinRecipients).toBeLessThan(row.count);
    }
  }
});
