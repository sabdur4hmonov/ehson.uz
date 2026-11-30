import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  ForbiddenException,
  Get,
  Injectable,
  Module,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Campaign, Prisma } from '@prisma/client';
import {
  canTransition,
  DAY_MS,
  priorityScore,
  transition,
  type CampaignLifecycle,
  type CampaignState,
} from '@ehson/shared';
import { CurrentActor, Public, Roles } from './auth';
import { Actor, audit, Clock, Database, jsonSafe, requireIndependentReviewer } from './core';
import { AssignPayeeDto, CampaignDto, FeedDto, TransitionDto, UploadDto } from './dto';
import { Storage } from './storage';
import { requireEligiblePayee, verifiedDocumentFor } from './student-contract';
import { queueTelegramPublication } from './telegram-publication';

const applicantUploadStates: CampaignState[] = [
  'DRAFT', 'SUBMITTED', 'AUTO_CHECKED', 'REGISTRY_CHECKED',
];

export const publicStates: CampaignState[] = [
  'ANNOUNCED',
  'COLLECTING',
  'FUNDED',
  'EXPIRED',
  'CLOSED',
  'REPORTED',
];
const publicWhere: Prisma.CampaignWhereInput = {
  OR: [
    { state: { in: publicStates } },
    { state: 'SUSPENDED', announcedAt: { not: null } },
  ],
};
const publicSelect = {
  id: true,
  title: true,
  purpose: true,
  displayName: true,
  faceBlurred: true,
  state: true,
  category: true,
  region: true,
  district: true,
  riskLevel: true,
  priority: true,
  zakatEligible: true,
  targetTiyin: true,
  collectedTiyin: true,
  zakatCollectedTiyin: true,
  deadline: true,
  announcedAt: true,
  summaryPublishedAt: true,
  closingTotalTiyin: true,
  closingZakatTiyin: true,
  closingDonorCount: true,
  fund: { select: { name: true, bankAccount: true, contacts: true } },
  bakeryOffer: { select: { unitPriceTiyin: true } },
  steps: {
    where: { result: true },
    select: { step: true },
    orderBy: { step: 'asc' },
  },
} satisfies Prisma.CampaignSelect;

function toLifecycle(campaign: Campaign): CampaignLifecycle {
  const from = campaign.suspendedFrom;
  return {
    ...campaign,
    suspendedFrom: from === 'ANNOUNCED' || from === 'COLLECTING' ? from : null,
  };
}

function publicCampaign(
  record: Prisma.CampaignGetPayload<{ select: typeof publicSelect }>,
) {
  const {
    closingTotalTiyin,
    closingZakatTiyin,
    closingDonorCount,
    displayName,
    ...campaign
  } = record;
  const closingTotal = closingTotalTiyin ?? 0n;
  const [given, initial] = displayName?.trim().split(/\s+/, 2) ?? [];
  return {
    ...campaign,
    displayName: given
      ? given + (initial ? ' ' + Array.from(initial)[0] + '.' : '')
      : null,
    closingSummary: record.summaryPublishedAt
      ? {
          totalTiyin: closingTotalTiyin,
          zakatTiyin: closingZakatTiyin,
          donorCount: closingDonorCount,
          overshootTiyin: closingTotal > record.targetTiyin
            ? closingTotal - record.targetTiyin : 0n,
        }
      : null,
  };
}

@Injectable()
export class CampaignService {
  constructor(
    private readonly db: Database,
    private readonly clock: Clock,
    private readonly storage: Storage,
  ) {}

  async feed(query: FeedDto) {
    const now = this.clock.now();
    const records = await this.db.campaign.findMany({
      where: {
        state: 'COLLECTING',
        collectedTiyin: { lt: this.db.campaign.fields.targetTiyin },
        deadline: {
          gt: now,
          lte:
            query.urgent === 'true' ? new Date(+now + 7 * DAY_MS) : undefined,
        },
        category: query.category,
        region: query.region,
      },
      orderBy: [{ priority: 'desc' }, { deadline: 'asc' }, { id: 'asc' }],
      select: publicSelect,
      skip: query.offset,
      take: query.limit,
    });
    return jsonSafe(records.map(publicCampaign));
  }

  async announcements(query: FeedDto) {
    const records = await this.db.campaign.findMany({
      where: {
        state: 'ANNOUNCED',
        category: query.category,
        region: query.region,
      },
      orderBy: [{ announcedAt: 'asc' }, { id: 'asc' }],
      select: publicSelect,
      skip: query.offset,
      take: query.limit,
    });
    return jsonSafe(records.map(publicCampaign));
  }

  async detail(id: string) {
    const record = await this.db.campaign.findFirst({
      where: { id, ...publicWhere },
      select: publicSelect,
    });
    if (!record) throw new NotFoundException('CAMPAIGN_NOT_FOUND');
    return jsonSafe(publicCampaign(record));
  }

  async create(actor: Actor, dto: CampaignDto) {
    const targetTiyin = BigInt(dto.targetTiyin);
    const deadline = new Date(dto.deadline);
    if (targetTiyin <= 0n || deadline.getTime() <= +this.clock.now() + DAY_MS)
      throw new BadRequestException('INVALID_GOAL');
    const user = await this.db.user.findUniqueOrThrow({
      where: { id: actor.id },
      select: { myidVerified: true },
    });
    if (!user.myidVerified) throw new ForbiddenException('IDENTITY_UNVERIFIED');
    return this.db.atomic(async (tx) => {
      if (dto.payeeId) {
        const payee = await tx.payee.findUniqueOrThrow({ where: { id: dto.payeeId } });
        requireEligiblePayee(dto.category, payee.type);
        if (payee.contactUserId === actor.id)
          throw new ForbiddenException('BENEFICIARY_CONFLICT');
      }
      return tx.campaign.create({
        data: { ...dto, deadline, targetTiyin, beneficiaryId: actor.id },
        select: { id: true, state: true },
      });
    });
  }

  async documents(actor: Actor, id: string) {
    const campaign = await this.db.campaign.findFirst({
      where: { id, beneficiaryId: actor.id },
      select: {
        documents: { select: { id: true, type: true, verified: true }, orderBy: { id: 'asc' } },
      },
    });
    if (!campaign) throw new NotFoundException('CAMPAIGN_NOT_FOUND');
    return campaign.documents;
  }

  upload(actor: Actor, id: string, dto: UploadDto) {
    return this.db.atomic(async (tx) => {
      const campaign = await tx.campaign.findFirst({ where: { id, beneficiaryId: actor.id } });
      if (!campaign) throw new NotFoundException('CAMPAIGN_NOT_FOUND');
      if (!applicantUploadStates.includes(campaign.state))
        throw new ConflictException('DOCUMENT_UPLOAD_UNAVAILABLE');
      return this.storage.documentUpload(tx, id, actor.id, dto);
    });
  }

  async submit(actor: Actor, id: string) {
    return this.db.atomic(async (tx) => {
      const record = await tx.campaign.findUnique({ where: { id } });
      if (!record || record.beneficiaryId !== actor.id)
        throw new NotFoundException('CAMPAIGN_NOT_FOUND');
      return jsonSafe(
        await this.move(tx, record, 'SUBMITTED', this.clock.now(), actor.id),
      );
    });
  }

  async assignPayee(actor: Actor, id: string, payeeId: string) {
    return this.db.atomic(async (tx) => {
      const current = await tx.campaign.findUniqueOrThrow({
        where: { id },
        include: { bakeryOffer: { select: { id: true } } },
      });
      if (current.announcedAt || current.state === 'REJECTED' || current.bakeryOffer)
        throw new ConflictException('PAYEE_LOCKED');
      const payee = await tx.payee.findUniqueOrThrow({ where: { id: payeeId } });
      requireEligiblePayee(current.category, payee.type);
      if (payee.contactUserId === current.beneficiaryId)
        throw new ForbiddenException('BENEFICIARY_CONFLICT');
      await tx.campaign.update({ where: { id }, data: { payeeId } });
      await audit(tx, 'CAMPAIGN_PAYEE_ASSIGNED', id, actor.id, { payeeId });
      return { id, payeeId };
    });
  }

  async manual(actor: Actor, id: string, request: TransitionDto) {
    return this.db.atomic(async (tx) => {
      const campaign = await tx.campaign.findUniqueOrThrow({ where: { id } });
      requireIndependentReviewer(campaign, actor.id);
      const reviewStates = [
        'AUTO_CHECKED',
        'REGISTRY_CHECKED',
        'DOCS_VERIFIED',
        'FIELD_VERIFIED',
        'APPROVED',
        'REJECTED',
      ];
      const resumes =
        campaign.state === 'SUSPENDED' && request.to === campaign.suspendedFrom;
      if (
        !reviewStates.includes(request.to) &&
        !(
          actor.roles.includes('ADMIN') &&
          (['ANNOUNCED', 'SUSPENDED', 'CLOSED'].includes(request.to) || resumes)
        )
      ) {
        throw new ForbiddenException('TRANSITION_NOT_AVAILABLE');
      }
      return jsonSafe(
        await this.move(
          tx,
          campaign,
          request.to,
          this.clock.now(),
          actor.id,
          request,
        ),
      );
    });
  }

  async move(
    tx: Prisma.TransactionClient,
    campaign: Campaign,
    to: CampaignState,
    now: Date,
    actorId?: string,
    args: Pick<TransitionDto, 'reason' | 'registryStatus'> = {},
  ) {
    const requiredStep: Partial<Record<CampaignState, number>> = {
      AUTO_CHECKED: 1,
      REGISTRY_CHECKED: 2,
      DOCS_VERIFIED: 3,
      FIELD_VERIFIED: 4,
    };
    const step = requiredStep[to];
    if (
      step !== undefined &&
      !(await tx.verificationStep.count({
        where: { campaignId: campaign.id, step, result: true },
      }))
    ) {
      throw new ConflictException('VERIFICATION_REQUIRED');
    }
    if (campaign.category === 'STUDENT_CONTRACT') {
      if (to === 'DOCS_VERIFIED' && !await tx.campaignDocument.count({
        where: verifiedDocumentFor(campaign.id, campaign.category),
      })) throw new ConflictException('UNIVERSITY_CONTRACT_REQUIRED');
      if (to === 'APPROVED' || to === 'ANNOUNCED') {
        const payee = campaign.payeeId
          ? await tx.payee.findUnique({ where: { id: campaign.payeeId }, select: { type: true } })
          : null;
        requireEligiblePayee(campaign.category, payee?.type);
      }
    }
    const ballots =
      to === 'APPROVED'
        ? await tx.commissionVote.findMany({
            where: { campaignId: campaign.id, voterId: { not: campaign.beneficiaryId } },
          })
        : [];
    const donors =
      to === 'CLOSED'
        ? await tx.donation.findMany({
            where: {
              campaignId: campaign.id,
              status: 'PAID',
              donorId: { not: null },
            },
            distinct: ['donorId'],
            select: { donorId: true },
          })
        : [];
    const guestCount =
      to === 'CLOSED'
        ? await tx.donation.count({
            where: { campaignId: campaign.id, status: 'PAID', donorId: null },
          })
        : 0;
    const result = transition(toLifecycle(campaign), to, {
      ...args,
      now,
      ballots,
      donorCount: donors.length + guestCount,
    });
    if (!result.ok) throw new ConflictException(result.error);
    const changed = result.campaign;
    if (to === 'APPROVED') {
      await tx.verificationStep.create({
        data: {
          campaignId: campaign.id,
          step: 5,
          verifierId: actorId ?? 'system',
          result: true,
        },
      });
    }
    const completedVerificationSteps = await tx.verificationStep.count({
      where: { campaignId: campaign.id, result: true },
    });
    const priority = priorityScore({
      ...campaign,
      state: to,
      completedVerificationSteps,
      daysLeft: (+campaign.deadline - +now) / DAY_MS,
      daysShown: changed.announcedAt
        ? (+now - +changed.announcedAt) / DAY_MS
        : 0,
    });
    const updated = await tx.campaign.update({
      where: { id: campaign.id },
      data: {
        state: to,
        priority,
        reason: changed.reason,
        suspendedFrom: changed.suspendedFrom,
        registryStatus: changed.registryStatus,
        announcedAt: changed.announcedAt,
        closedAt: changed.closedAt,
        summaryPublishDueAt: changed.summaryPublishDueAt,
        summaryPublishedAt: changed.summaryPublishedAt,
        closingTotalTiyin: changed.closingSummary?.totalTiyin,
        closingZakatTiyin: changed.closingSummary?.zakatTiyin,
        closingDonorCount: changed.closingSummary?.donorCount,
      },
    });
    await audit(tx, 'CAMPAIGN_TRANSITION', campaign.id, actorId, {
      from: campaign.state,
      to,
    });
    if (to === 'ANNOUNCED' || to === 'REPORTED')
      await queueTelegramPublication(tx, updated, to, now);
    return { id: updated.id, state: updated.state };
  }

  async process(id: string, updatePriority: boolean) {
    await this.db.atomic(async (tx) => {
      const campaign = await tx.campaign.findUnique({ where: { id } });
      if (!campaign) return;
      const now = this.clock.now();
      const eligible = (to: CampaignState) =>
        canTransition(campaign.state, to, {
          now,
          campaign: toLifecycle(campaign),
          donorCount: 0,
        });
      if (campaign.state === 'ANNOUNCED' && eligible('COLLECTING')) {
        await this.move(tx, campaign, 'COLLECTING', now);
      } else if (campaign.state === 'COLLECTING' && eligible('FUNDED')) {
        await this.move(tx, campaign, 'FUNDED', now);
      } else if (campaign.state === 'COLLECTING' && eligible('EXPIRED')) {
        await this.move(tx, campaign, 'EXPIRED', now);
      } else if (campaign.state === 'FUNDED' || campaign.state === 'EXPIRED') {
        await this.move(tx, campaign, 'CLOSED', now);
      } else if (campaign.state === 'CLOSED') {
        await this.move(tx, campaign, 'REPORTED', now);
      } else if (campaign.state === 'COLLECTING' && updatePriority) {
        const completedVerificationSteps = await tx.verificationStep.count({
          where: { campaignId: id, result: true },
        });
        const priority = priorityScore({
          ...campaign,
          completedVerificationSteps,
          daysLeft: (+campaign.deadline - +now) / DAY_MS,
          daysShown: campaign.announcedAt
            ? (+now - +campaign.announcedAt) / DAY_MS
            : 0,
        });
        await tx.campaign.update({ where: { id }, data: { priority } });
      }
    });
  }
}

@ApiTags('campaigns')
@Controller('campaigns')
class CampaignController {
  constructor(private readonly campaigns: CampaignService) {}

  @Public() @Get() feed(@Query() query: FeedDto) {
    return this.campaigns.feed(query);
  }
  @Public() @Get('announcements') announcements(@Query() query: FeedDto) {
    return this.campaigns.announcements(query);
  }
  @Public() @Get(':id') detail(@Param('id', ParseUUIDPipe) id: string) {
    return this.campaigns.detail(id);
  }

  @ApiBearerAuth()
  @Roles('BENEFICIARY')
  @Post()
  create(@CurrentActor() actor: Actor, @Body() dto: CampaignDto) {
    return this.campaigns.create(actor, dto);
  }

  @ApiBearerAuth()
  @Roles('BENEFICIARY')
  @Get(':id/documents')
  documents(@CurrentActor() actor: Actor, @Param('id', ParseUUIDPipe) id: string) {
    return this.campaigns.documents(actor, id);
  }

  @ApiBearerAuth()
  @Roles('BENEFICIARY')
  @Post(':id/documents')
  upload(
    @CurrentActor() actor: Actor,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UploadDto,
  ) {
    return this.campaigns.upload(actor, id, dto);
  }

  @ApiBearerAuth()
  @Roles('BENEFICIARY')
  @Post(':id/submit')
  submit(@CurrentActor() actor: Actor, @Param('id', ParseUUIDPipe) id: string) {
    return this.campaigns.submit(actor, id);
  }

  @ApiBearerAuth()
  @Roles('ADMIN')
  @Patch(':id/payee')
  assignPayee(
    @CurrentActor() actor: Actor,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: AssignPayeeDto,
  ) {
    return this.campaigns.assignPayee(actor, id, dto.payeeId);
  }

  @ApiBearerAuth()
  @Roles('COMMISSION', 'RELIGIOUS_ADVISOR', 'ADMIN')
  @Post(':id/transition')
  move(
    @CurrentActor() actor: Actor,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: TransitionDto,
  ) {
    return this.campaigns.manual(actor, id, dto);
  }
}

@Module({
  providers: [CampaignService],
  controllers: [CampaignController],
  exports: [CampaignService],
})
export class CampaignsModule {}
