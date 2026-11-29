import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Get,
  Injectable,
  Module,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { commissionStatus, type CampaignState } from '@ehson/shared';
import { CurrentActor, Roles } from './auth';
import { Actor, audit, Database, jsonSafe, requireIndependentReviewer } from './core';
import {
  BallotDto,
  QueueDto,
  StepDto,
  UploadDto,
  VerificationDto,
  ZakatEligibilityDto,
} from './dto';
import { Storage } from './storage';
import { verifiedDocumentFor } from './student-contract';

const stepStates: Record<number, CampaignState[]> = {
  1: ['SUBMITTED'],
  2: ['AUTO_CHECKED'],
  3: ['AUTO_CHECKED', 'REGISTRY_CHECKED'],
  4: ['DOCS_VERIFIED'],
};
const queueStates: CampaignState[] = [
  'SUBMITTED',
  'AUTO_CHECKED',
  'REGISTRY_CHECKED',
  'DOCS_VERIFIED',
  'FIELD_VERIFIED',
  'APPROVED',
];

@Injectable()
class VerificationService {
  constructor(
    private readonly db: Database,
    private readonly storage: Storage,
  ) {}

  async queue(dto: QueueDto) {
    return jsonSafe(
      await this.db.campaign.findMany({
        where: { state: dto.state ?? { in: queueStates } },
        orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
        select: {
          id: true,
          state: true,
          title: true,
          region: true,
          deadline: true,
          targetTiyin: true,
        },
        skip: dto.offset,
        take: 40,
      }),
    );
  }

  async review(id: string) {
    const campaign = await this.db.campaign.findUniqueOrThrow({
      where: { id },
      select: {
        id: true,
        title: true,
        purpose: true,
        category: true,
        state: true,
        suspendedFrom: true,
        registryStatus: true,
        zakatEligible: true,
        payeeId: true,
        announcedAt: true,
        documents: { select: { id: true, type: true, verified: true } },
        steps: true,
        votes: { select: { voterId: true, roles: true, approved: true } },
      },
    });
    return { ...campaign, commission: commissionStatus(campaign.votes) };
  }

  async step(id: string, actor: Actor, dto: StepDto) {
    if ((dto.lat == null) !== (dto.lng == null))
      throw new BadRequestException('COORDINATES_REQUIRED');
    return this.db.atomic(async (tx) => {
      const campaign = await tx.campaign.findUniqueOrThrow({ where: { id } });
      requireIndependentReviewer(campaign, actor.id);
      if (!stepStates[dto.step].includes(campaign.state))
        throw new ConflictException('STEP_OUT_OF_ORDER');
      if (dto.step === 4 && await tx.fieldVisit.count({ where: {
        campaignId: id, status: { in: ['ASSIGNED', 'SUBMITTED', 'APPROVED'] },
      } })) throw new ConflictException('FIELD_VISIT_REVIEW_REQUIRED');
      if (
        dto.step === 3 &&
        dto.result &&
        !(await tx.campaignDocument.count({
          where: verifiedDocumentFor(id, campaign.category),
        }))
      ) {
        throw new ConflictException(campaign.category === 'STUDENT_CONTRACT'
          ? 'UNIVERSITY_CONTRACT_REQUIRED' : 'VERIFIED_DOCUMENT_REQUIRED');
      }
      const data = {
        verifierId: actor.id,
        result: dto.result,
        note: dto.note ?? null,
        createdAt: new Date(),
      };
      const saved = await tx.verificationStep.upsert({
        where: { campaignId_step: { campaignId: id, step: dto.step } },
        create: { ...data, campaignId: id, step: dto.step },
        update: data,
      });
      if (dto.lat != null && dto.lng != null) {
        await tx.$executeRaw`UPDATE "VerificationStep" SET gps = ST_SetSRID(ST_MakePoint(${dto.lng}, ${dto.lat}), 4326)::geography WHERE id = ${saved.id}`;
      } else {
        await tx.$executeRaw`UPDATE "VerificationStep" SET gps = NULL WHERE id = ${saved.id}`;
      }
      await audit(tx, 'VERIFICATION_STEP', id, actor.id, {
        step: dto.step,
        result: dto.result,
      });
      return { id: saved.id, step: saved.step, result: saved.result };
    });
  }

  async vote(id: string, actor: Actor, dto: BallotDto) {
    return this.db.atomic(async (tx) => {
      const campaign = await tx.campaign.findUniqueOrThrow({ where: { id } });
      requireIndependentReviewer(campaign, actor.id);
      if (campaign.state !== 'FIELD_VERIFIED')
        throw new ConflictException('VOTING_UNAVAILABLE');
      await tx.commissionVote.upsert({
        where: { campaignId_voterId: { campaignId: id, voterId: actor.id } },
        create: {
          campaignId: id,
          voterId: actor.id,
          roles: actor.roles,
          approved: dto.approved,
        },
        update: { roles: actor.roles, approved: dto.approved },
      });
      await audit(tx, 'COMMISSION_VOTE', id, actor.id, {
        approved: dto.approved,
      });
      return commissionStatus(
        await tx.commissionVote.findMany({ where: { campaignId: id } }),
      );
    });
  }

  async zakat(id: string, actor: Actor, dto: ZakatEligibilityDto) {
    return this.db.atomic(async (tx) => {
      const campaign = await tx.campaign.findUniqueOrThrow({ where: { id } });
      requireIndependentReviewer(campaign, actor.id);
      if (!['FIELD_VERIFIED', 'APPROVED'].includes(campaign.state))
        throw new ConflictException('ZAKAT_REVIEW_UNAVAILABLE');
      await tx.campaign.update({ where: { id }, data: dto });
      await audit(tx, 'ZAKAT_ELIGIBILITY', id, actor.id, {
        zakatEligible: dto.zakatEligible,
      });
      return dto;
    });
  }

  async upload(campaignId: string, actor: Actor, dto: UploadDto) {
    return this.db.atomic(async (tx) => {
      const campaign = await tx.campaign.findUniqueOrThrow({
        where: { id: campaignId },
      });
      if (!queueStates.includes(campaign.state))
        throw new ConflictException('DOCUMENT_UPLOAD_UNAVAILABLE');
      return this.storage.documentUpload(tx, campaignId, actor.id, dto);
    });
  }

  async view(id: string, actor: Actor) {
    const doc = await this.db.campaignDocument.findUniqueOrThrow({
      where: { id },
    });
    const url = await this.storage.get(doc.storageKey);
    await audit(this.db, 'DOCUMENT_VIEW', id, actor.id);
    return { url, expiresIn: 300 };
  }

  async verify(id: string, actor: Actor, dto: VerificationDto) {
    const doc = await this.db.campaignDocument.findUniqueOrThrow({
      where: { id },
      include: { campaign: { select: { beneficiaryId: true } } },
    });
    requireIndependentReviewer(doc.campaign, actor.id);
    if (dto.verified) await this.storage.check(doc.storageKey);
    return this.db.atomic(async (tx) => {
      const campaign = await tx.campaign.findUniqueOrThrow({
        where: { id: doc.campaignId },
      });
      if (
        !['SUBMITTED', 'AUTO_CHECKED', 'REGISTRY_CHECKED'].includes(
          campaign.state,
        )
      )
        throw new ConflictException('DOCUMENT_REVIEW_UNAVAILABLE');
      await tx.campaignDocument.update({ where: { id }, data: dto });
      if (
        !dto.verified &&
        !(await tx.campaignDocument.count({
          where: verifiedDocumentFor(doc.campaignId, campaign.category),
        }))
      ) {
        await tx.verificationStep.updateMany({
          where: { campaignId: doc.campaignId, step: 3 },
          data: { result: false },
        });
      }
      await audit(tx, 'DOCUMENT_VERIFICATION', id, actor.id, {
        verified: dto.verified,
      });
      return dto;
    });
  }
}

@ApiBearerAuth()
@ApiTags('verification')
@Roles('COMMISSION', 'RELIGIOUS_ADVISOR', 'ADMIN')
@Controller('verification')
class VerificationController {
  constructor(private readonly service: VerificationService) {}

  @Get('queue') queue(@Query() dto: QueueDto) {
    return this.service.queue(dto);
  }
  @Get(':id') review(@Param('id', ParseUUIDPipe) id: string) {
    return this.service.review(id);
  }

  @Post(':id/steps') step(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentActor() actor: Actor,
    @Body() dto: StepDto,
  ) {
    return this.service.step(id, actor, dto);
  }

  @Roles('COMMISSION', 'RELIGIOUS_ADVISOR')
  @Post(':id/votes')
  vote(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentActor() actor: Actor,
    @Body() dto: BallotDto,
  ) {
    return this.service.vote(id, actor, dto);
  }

  @Roles('RELIGIOUS_ADVISOR')
  @Patch(':id/zakat')
  zakat(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentActor() actor: Actor,
    @Body() dto: ZakatEligibilityDto,
  ) {
    return this.service.zakat(id, actor, dto);
  }

  @Post(':id/documents') upload(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentActor() actor: Actor,
    @Body() dto: UploadDto,
  ) {
    return this.service.upload(id, actor, dto);
  }

  @Get('documents/:id') view(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentActor() actor: Actor,
  ) {
    return this.service.view(id, actor);
  }

  @Patch('documents/:id') verify(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentActor() actor: Actor,
    @Body() dto: VerificationDto,
  ) {
    return this.service.verify(id, actor, dto);
  }
}

@Module({
  controllers: [VerificationController],
  providers: [VerificationService],
})
export class VerificationModule {}
