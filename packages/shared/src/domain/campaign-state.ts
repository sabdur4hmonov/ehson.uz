import type { CampaignState, RegistryStatus, Role } from '../types';

export const DAY_MS = 86_400_000;

export interface CommissionBallot {
  voterId: string;
  roles: readonly Role[];
  approved: boolean;
}

export function commissionStatus(ballots: readonly CommissionBallot[]) {
  const eligible = ballots.filter(
    (ballot) =>
      ballot.roles.includes('COMMISSION') ||
      ballot.roles.includes('RELIGIOUS_ADVISOR'),
  );
  const unique = [
    ...new Map(eligible.map((ballot) => [ballot.voterId, ballot])).values(),
  ];
  const yes = unique.filter((ballot) => ballot.approved).length;
  const hasAdvisor = unique.some((ballot) =>
    ballot.roles.includes('RELIGIOUS_ADVISOR'),
  );
  return {
    total: unique.length,
    yes,
    hasAdvisor,
    approved: unique.length >= 3 && yes * 2 > unique.length && hasAdvisor,
  };
}

export interface ClosingSummary {
  totalTiyin: bigint;
  zakatTiyin: bigint;
  donorCount: number;
}

export interface CampaignLifecycle {
  state: CampaignState;
  targetTiyin: bigint;
  collectedTiyin: bigint;
  zakatCollectedTiyin: bigint;
  deadline: Date;
  registryStatus?: RegistryStatus | null;
  announcedAt?: Date | null;
  suspendedFrom?: 'ANNOUNCED' | 'COLLECTING' | null;
  reason?: string | null;
  closedAt?: Date | null;
  closingSummary?: ClosingSummary | null;
  summaryPublishDueAt?: Date | null;
  summaryPublishedAt?: Date | null;
}

export interface TransitionContext {
  now: Date;
  campaign: CampaignLifecycle;
  registryStatus?: RegistryStatus;
  ballots?: readonly CommissionBallot[];
  reason?: string;
  donorCount?: number;
}

const next: Partial<Record<CampaignState, CampaignState>> = {
  DRAFT: 'SUBMITTED',
  SUBMITTED: 'AUTO_CHECKED',
  AUTO_CHECKED: 'REGISTRY_CHECKED',
  REGISTRY_CHECKED: 'DOCS_VERIFIED',
  DOCS_VERIFIED: 'FIELD_VERIFIED',
  FIELD_VERIFIED: 'APPROVED',
  APPROVED: 'ANNOUNCED',
  ANNOUNCED: 'COLLECTING',
  COLLECTING: 'FUNDED',
  FUNDED: 'CLOSED',
  EXPIRED: 'CLOSED',
  CLOSED: 'REPORTED',
};
const preApproval: ReadonlySet<CampaignState> = new Set([
  'DRAFT',
  'SUBMITTED',
  'AUTO_CHECKED',
  'REGISTRY_CHECKED',
  'DOCS_VERIFIED',
  'FIELD_VERIFIED',
]);

export type TransitionError =
  | 'INVALID_TRANSITION'
  | 'REASON_REQUIRED'
  | 'REGISTRY_STATUS_REQUIRED'
  | 'COMMISSION_REQUIRED'
  | 'ANNOUNCEMENT_TOO_RECENT'
  | 'INVALID_DEADLINE'
  | 'TARGET_NOT_MET'
  | 'DEADLINE_NOT_PASSED'
  | 'DONOR_COUNT_REQUIRED';

function transitionError(
  from: CampaignState,
  to: CampaignState,
  context: TransitionContext,
): TransitionError | undefined {
  const { campaign, now } = context;
  if (from === 'SUSPENDED')
    return to === campaign.suspendedFrom ? undefined : 'INVALID_TRANSITION';
  if (to === 'REJECTED' || to === 'SUSPENDED') {
    const eligible =
      to === 'REJECTED'
        ? preApproval.has(from)
        : from === 'ANNOUNCED' || from === 'COLLECTING';
    if (!eligible) return 'INVALID_TRANSITION';
    return context.reason?.trim() ? undefined : 'REASON_REQUIRED';
  }
  if (from === 'COLLECTING' && to === 'EXPIRED') {
    if (campaign.collectedTiyin >= campaign.targetTiyin)
      return 'INVALID_TRANSITION';
    return now >= campaign.deadline ? undefined : 'DEADLINE_NOT_PASSED';
  }
  const skipRegistry = from === 'AUTO_CHECKED' && to === 'DOCS_VERIFIED';
  if (skipRegistry && context.registryStatus !== 'SKIPPED')
    return 'REGISTRY_STATUS_REQUIRED';
  if (next[from] !== to && !skipRegistry) return 'INVALID_TRANSITION';
  if (
    to === 'REGISTRY_CHECKED' &&
    context.registryStatus !== 'FOUND' &&
    context.registryStatus !== 'NOT_FOUND'
  ) {
    return 'REGISTRY_STATUS_REQUIRED';
  }
  if (to === 'APPROVED' && !commissionStatus(context.ballots ?? []).approved)
    return 'COMMISSION_REQUIRED';
  if (
    to === 'ANNOUNCED' &&
    campaign.deadline.getTime() <= now.getTime() + DAY_MS
  )
    return 'INVALID_DEADLINE';
  if (
    to === 'COLLECTING' &&
    (!campaign.announcedAt ||
      now.getTime() < campaign.announcedAt.getTime() + DAY_MS)
  ) {
    return 'ANNOUNCEMENT_TOO_RECENT';
  }
  if (to === 'FUNDED' && campaign.collectedTiyin < campaign.targetTiyin)
    return 'TARGET_NOT_MET';
  if (
    to === 'CLOSED' &&
    (context.donorCount === undefined ||
      !Number.isSafeInteger(context.donorCount) ||
      context.donorCount < 0)
  ) {
    return 'DONOR_COUNT_REQUIRED';
  }
}

export function canTransition(
  from: CampaignState,
  to: CampaignState,
  context: TransitionContext,
): boolean {
  return transitionError(from, to, context) === undefined;
}

export type TransitionResult =
  | { ok: true; campaign: CampaignLifecycle }
  | { ok: false; error: TransitionError };

export function transition(
  campaign: CampaignLifecycle,
  to: CampaignState,
  context: Omit<TransitionContext, 'campaign'>,
): TransitionResult {
  const error = transitionError(campaign.state, to, { ...context, campaign });
  if (error) return { ok: false, error };

  const result: CampaignLifecycle = { ...campaign, state: to };
  if (
    to === 'REGISTRY_CHECKED' ||
    (campaign.state === 'AUTO_CHECKED' && to === 'DOCS_VERIFIED')
  ) {
    result.registryStatus = context.registryStatus;
  }
  if (to === 'REJECTED' || to === 'SUSPENDED')
    result.reason = context.reason?.trim();
  if (
    to === 'SUSPENDED' &&
    (campaign.state === 'ANNOUNCED' || campaign.state === 'COLLECTING')
  ) {
    result.suspendedFrom = campaign.state;
  }
  if (campaign.state === 'SUSPENDED') {
    result.suspendedFrom = null;
    result.reason = null;
  } else if (to === 'ANNOUNCED') {
    result.announcedAt = context.now;
  }
  if (to === 'CLOSED') {
    result.closedAt = context.now;
    result.summaryPublishDueAt = new Date(context.now.getTime() + DAY_MS);
    result.closingSummary = {
      totalTiyin: campaign.collectedTiyin,
      zakatTiyin: campaign.zakatCollectedTiyin,
      donorCount: context.donorCount ?? 0,
    };
  }
  if (to === 'REPORTED') result.summaryPublishedAt = context.now;
  return { ok: true, campaign: result };
}
