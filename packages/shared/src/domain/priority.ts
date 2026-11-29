import type { CampaignState, RiskLevel } from '../types';

export const priorityWeights = Object.freeze({
  urgency: 35,
  risk: 25,
  amount: 15,
  verification: 15,
  fairness: 10,
});
const riskFactors: Record<RiskLevel, number> = {
  LIFE_THREATENING: 1,
  HEALTH: 0.7,
  LIVING_CONDITIONS: 0.4,
  OTHER: 0.2,
};

export interface PriorityInput {
  state: CampaignState;
  riskLevel: RiskLevel;
  targetTiyin: bigint;
  collectedTiyin: bigint;
  daysLeft: number;
  daysShown: number;
  completedVerificationSteps: number;
}

const clamp = (value: number, max: number) => Math.max(0, Math.min(value, max));

export function isFeedEligible(
  input: Pick<PriorityInput, 'state' | 'collectedTiyin' | 'targetTiyin'>,
): boolean {
  return (
    input.state === 'COLLECTING' &&
    input.targetTiyin > 0n &&
    input.collectedTiyin < input.targetTiyin
  );
}

export function priorityScore(input: PriorityInput): number {
  if (!isFeedEligible(input)) return 0;
  const collected = input.collectedTiyin < 0n ? 0n : input.collectedTiyin;
  const ratio =
    Number((collected * 1_000_000_000n) / input.targetTiyin) / 1_000_000_000;
  const urgency = 1 - clamp(input.daysLeft, 90) / 90;
  const amount = collected * 5n >= input.targetTiyin * 4n ? 1 : 1 - ratio;
  const verification = clamp(input.completedVerificationSteps, 5) / 5;
  const fairness = (clamp(input.daysShown, 30) / 30) * (1 - ratio);
  return (
    priorityWeights.urgency * urgency +
    priorityWeights.risk * riskFactors[input.riskLevel] +
    priorityWeights.amount * amount +
    priorityWeights.verification * verification +
    priorityWeights.fairness * fairness
  );
}
