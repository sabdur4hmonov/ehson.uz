import {
  calculateZakat,
  canTransition,
  commissionStatus,
  DAY_MS,
  formatMoney,
  isFeedEligible,
  MIN_DONATION_TIYIN,
  priorityScore,
  somToTiyin,
  transition,
  validateDonation,
  type CampaignLifecycle,
  type CommissionBallot,
  type PriorityInput,
} from '..';

const now = new Date('2026-11-26T12:00:00Z');
const deadline = new Date(+now + 2 * DAY_MS);
const campaign: CampaignLifecycle = {
  state: 'DRAFT',
  targetTiyin: 1_000_000n,
  collectedTiyin: 0n,
  zakatCollectedTiyin: 0n,
  deadline,
};
const ballots: CommissionBallot[] = [
  { voterId: 'a', roles: ['COMMISSION'], approved: true },
  { voterId: 'b', roles: ['COMMISSION'], approved: true },
  { voterId: 'c', roles: ['RELIGIOUS_ADVISOR'], approved: false },
];

test('money converts and formats exact tiyin in all supported locales', () => {
  expect(somToTiyin('12500000')).toBe(1_250_000_000n);
  expect(somToTiyin('12,5')).toBe(1250n);
  expect(() => somToTiyin('1.001')).toThrow(RangeError);
  expect(formatMoney(1_250_000_000n, 'uz-Latn')).toBe("12 500 000 so'm");
  expect(formatMoney(12_350n, 'uz-Cyrl')).toBe('123,50 сўм');
  expect(formatMoney(-1n, 'ru')).toBe('−0,01 сум');
});

test('commission counts distinct voters, strict majority and a religious advisor', () => {
  expect(commissionStatus(ballots)).toEqual({
    total: 3,
    yes: 2,
    hasAdvisor: true,
    approved: true,
  });
  expect(commissionStatus([ballots[0], ballots[0], ballots[2]]).approved).toBe(
    false,
  );
  expect(
    commissionStatus([
      ballots[0],
      { ...ballots[1], roles: ['DONOR'] },
      ballots[2],
    ]).approved,
  ).toBe(false);
  expect(
    commissionStatus(
      ballots.map((ballot) => ({ ...ballot, roles: ['COMMISSION'] })),
    ).approved,
  ).toBe(false);
  expect(
    commissionStatus([
      ...ballots,
      { voterId: 'd', roles: ['COMMISSION'], approved: false },
    ]).approved,
  ).toBe(false);
});

test('registry status is required when checking or skipping', () => {
  const checked = { ...campaign, state: 'AUTO_CHECKED' } as const;
  expect(transition(checked, 'DOCS_VERIFIED', { now })).toEqual({
    ok: false,
    error: 'REGISTRY_STATUS_REQUIRED',
  });
  expect(
    transition(checked, 'DOCS_VERIFIED', { now, registryStatus: 'SKIPPED' }),
  ).toMatchObject({ campaign: { registryStatus: 'SKIPPED' } });
  expect(
    transition(checked, 'REGISTRY_CHECKED', {
      now,
      registryStatus: 'NOT_FOUND',
    }),
  ).toMatchObject({ campaign: { registryStatus: 'NOT_FOUND' } });
});

test('approval and public collection use their exact boundaries', () => {
  const checked = { ...campaign, state: 'FIELD_VERIFIED' } as const;
  expect(transition(checked, 'APPROVED', { now })).toEqual({
    ok: false,
    error: 'COMMISSION_REQUIRED',
  });
  expect(transition(checked, 'APPROVED', { now, ballots })).toMatchObject({
    campaign: { state: 'APPROVED' },
  });
  expect(
    transition({ ...campaign, state: 'APPROVED' }, 'ANNOUNCED', { now }),
  ).toMatchObject({ campaign: { announcedAt: now } });
  const announced = {
    ...campaign,
    state: 'ANNOUNCED',
    announcedAt: now,
  } as const;
  expect(
    canTransition('ANNOUNCED', 'COLLECTING', {
      campaign: announced,
      now: new Date(+now + DAY_MS - 1),
    }),
  ).toBe(false);
  expect(
    canTransition('ANNOUNCED', 'COLLECTING', {
      campaign: announced,
      now: new Date(+now + DAY_MS),
    }),
  ).toBe(true);
});

test('rejection and suspension record a reason and preserve the original announcement', () => {
  expect(transition(campaign, 'REJECTED', { now })).toEqual({
    ok: false,
    error: 'REASON_REQUIRED',
  });
  expect(
    transition(campaign, 'REJECTED', { now, reason: 'documents incomplete' }),
  ).toMatchObject({ campaign: { reason: 'documents incomplete' } });
  const suspended = transition(
    { ...campaign, state: 'ANNOUNCED', announcedAt: now },
    'SUSPENDED',
    { now, reason: 'review' },
  );
  if (!suspended.ok) throw new Error(suspended.error);
  expect(transition(suspended.campaign, 'COLLECTING', { now })).toEqual({
    ok: false,
    error: 'INVALID_TRANSITION',
  });
  expect(
    transition(suspended.campaign, 'ANNOUNCED', { now: deadline }),
  ).toMatchObject({ campaign: { announcedAt: now, reason: null } });
});

test('funding, expiry and closing summary preserve separate zakat amounts', () => {
  const collecting = { ...campaign, state: 'COLLECTING' } as const;
  expect(transition(collecting, 'EXPIRED', { now })).toEqual({
    ok: false,
    error: 'DEADLINE_NOT_PASSED',
  });
  expect(transition(collecting, 'EXPIRED', { now: deadline })).toMatchObject({
    campaign: { state: 'EXPIRED' },
  });
  expect(transition(collecting, 'FUNDED', { now })).toEqual({
    ok: false,
    error: 'TARGET_NOT_MET',
  });
  const funded = transition(
    {
      ...collecting,
      collectedTiyin: campaign.targetTiyin,
      zakatCollectedTiyin: 300_000n,
    },
    'FUNDED',
    { now },
  );
  if (!funded.ok) throw new Error(funded.error);
  const closed = transition(funded.campaign, 'CLOSED', { now, donorCount: 2 });
  if (!closed.ok) throw new Error(closed.error);
  expect(closed.campaign.closingSummary).toEqual({
    totalTiyin: 1_000_000n,
    zakatTiyin: 300_000n,
    donorCount: 2,
  });
  expect(closed.campaign.summaryPublishDueAt).toEqual(new Date(+now + DAY_MS));
  expect(transition(closed.campaign, 'REPORTED', { now })).toMatchObject({
    campaign: { summaryPublishedAt: now },
  });
});

test('priority saturates and fully funded or zero-target campaigns are excluded', () => {
  const input: PriorityInput = {
    ...campaign,
    state: 'COLLECTING',
    riskLevel: 'LIFE_THREATENING',
    daysLeft: -2,
    daysShown: 31,
    completedVerificationSteps: 5,
  };
  expect(priorityScore(input)).toBe(100);
  expect(priorityScore({ ...input, targetTiyin: 0n })).toBe(0);
  expect(priorityScore({ ...input, collectedTiyin: 800_000n })).toBe(92);
  expect(priorityScore({ ...input, collectedTiyin: 799_999n })).toBeLessThan(
    92,
  );
  expect(priorityScore({ ...input, collectedTiyin: input.targetTiyin })).toBe(
    0,
  );
  expect(isFeedEligible({ ...input, state: 'FUNDED' })).toBe(false);
});

test('zakat supports fractional metal weight, deductible debts and mode overrides', () => {
  const input = {
    cashTiyin: 590_000n,
    bankTiyin: 10_000n,
    goldGrams: '1.000',
    silverGrams: '0,500',
    tradeGoodsTiyin: 10_000n,
    receivablesTiyin: 5_000n,
    debtsDueTiyin: 15_500n,
    goldPriceTiyinPerGram: 40_000n,
    silverPriceTiyinPerGram: 1000n,
  };
  expect(calculateZakat(input)).toMatchObject({
    zakatableWealthTiyin: 640_000n,
    nisabTiyin: 595_000n,
    isObligatory: true,
    zakatDueTiyin: 16_000n,
    breakdown: { goldTiyin: 40_000n, silverTiyin: 500n },
  });
  expect(calculateZakat({ ...input, mode: 'GOLD' })).toMatchObject({
    nisabTiyin: 3_400_000n,
    isObligatory: false,
    zakatDueTiyin: 0n,
  });
  expect(
    calculateZakat({ ...input, mode: 'SILVER', debtsDueTiyin: 60_500n })
      .isObligatory,
  ).toBe(true);
  expect(
    calculateZakat({ ...input, debtsDueTiyin: 999_999n }).zakatableWealthTiyin,
  ).toBe(0n);
  expect(() => calculateZakat({ ...input, goldGrams: '-1' })).toThrow(
    RangeError,
  );
});

test('donation gates collection, segregates zakat, and defaults to anonymity', () => {
  const input = {
    state: 'COLLECTING',
    zakatEligible: false,
    amountTiyin: MIN_DONATION_TIYIN,
    type: 'SADAQA',
  } as const;
  expect(validateDonation(input)).toEqual({ ok: true, anonymous: true });
  expect(validateDonation({ ...input, anonymous: false })).toEqual({
    ok: true,
    anonymous: false,
  });
  expect(validateDonation({ ...input, state: 'ANNOUNCED' })).toEqual({
    ok: false,
    error: 'COLLECTION_CLOSED',
  });
  expect(validateDonation({ ...input, type: 'ZAKAT' })).toEqual({
    ok: false,
    error: 'ZAKAT_INELIGIBLE',
  });
  expect(
    validateDonation({ ...input, amountTiyin: MIN_DONATION_TIYIN - 1n }),
  ).toEqual({ ok: false, error: 'AMOUNT_TOO_SMALL' });
});
