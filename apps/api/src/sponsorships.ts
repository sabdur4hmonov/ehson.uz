import {
  BadRequestException, Body, ConflictException, Controller, Get, Injectable,
  NotFoundException, Param, ParseUUIDPipe, Patch, Post,
} from '@nestjs/common';
import { ApiBearerAuth, ApiProperty, ApiTags } from '@nestjs/swagger';
import { Prisma, type OrphanNeed, type Sponsorship, type SponsorshipMessageResponse, type SponsorshipMessageTopic } from '@prisma/client';
import { ArrayMaxSize, ArrayUnique, IsArray, IsIn, IsInt, IsUUID, Matches, Max, Min } from 'class-validator';
import { CurrentActor } from './auth';
import { Actor, audit, Clock, Database, devOnly, jsonSafe } from './core';
import { tiyinPattern } from './dto';
import { orphanNeeds, orphanPublicFields, requireStaffProfile } from './orphan-policy';

interface RecurringPayment {
  requestId: string;
  fundBankAccount: string;
  monthlyTiyin: bigint;
}

export abstract class RecurringPaymentProvider {
  abstract start(payment: RecurringPayment): Promise<string>;
  abstract cancel(subscriptionId: string): Promise<void>;
}

@Injectable()
export class MockRecurringPaymentProvider extends RecurringPaymentProvider {
  async start({ requestId }: RecurringPayment) {
    devOnly();
    return `mock_subscription_${requestId}`;
  }

  async cancel() {
    devOnly();
  }
}

class StartSponsorshipDto {
  @ApiProperty() @IsUUID('4') requestId!: string;
  @ApiProperty({ example: '100000' }) @Matches(tiyinPattern) monthlyTiyin!: string;
}

class SponsorshipReportDto {
  @ApiProperty() @IsInt() @Min(2025) @Max(9999) year!: number;
  @ApiProperty() @IsInt() @Min(1) @Max(4) quarter!: number;
  @ApiProperty() @Matches(tiyinPattern) spentTiyin!: string;
  @ApiProperty({ enum: orphanNeeds, isArray: true })
  @IsArray() @ArrayMaxSize(5) @ArrayUnique() @IsIn(orphanNeeds, { each: true })
  needsCovered!: OrphanNeed[];
}

const topics = ['QUARTERLY_REPORT', 'SUPPORT', 'ACCOUNT'] satisfies SponsorshipMessageTopic[];
const responses = ['ACKNOWLEDGED', 'SEE_REPORT', 'CONTACT_FUND'] satisfies SponsorshipMessageResponse[];

class SponsorshipMessageDto {
  @ApiProperty({ enum: topics }) @IsIn(topics) topic!: SponsorshipMessageTopic;
}

class SponsorshipResponseDto {
  @ApiProperty({ enum: responses }) @IsIn(responses) response!: SponsorshipMessageResponse;
}

const sponsorshipFields = {
  id: true, monthlyTiyin: true, status: true, createdAt: true, cancelledAt: true,
  profile: { select: orphanPublicFields },
} satisfies Prisma.SponsorshipSelect;

const reportFields = {
  id: true, year: true, quarter: true, spentTiyin: true, needsCovered: true, publishedAt: true,
} satisfies Prisma.SponsorshipReportSelect;

const messageFields = {
  id: true, topic: true, response: true, createdAt: true, respondedAt: true,
} satisfies Prisma.SponsorshipMessageSelect;

@Injectable()
export class Sponsorships {
  constructor(
    private readonly db: Database,
    private readonly clock: Clock,
    private readonly provider: RecurringPaymentProvider,
  ) {}

  private requireOwner(tx: Prisma.TransactionClient, id: string, actor: Actor) {
    return tx.sponsorship.findFirstOrThrow({ where: { id, sponsorId: actor.id } });
  }

  async mine(actor: Actor) {
    return jsonSafe(await this.db.sponsorship.findMany({
      where: { sponsorId: actor.id }, orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
      take: 100, select: sponsorshipFields,
    }));
  }

  private matchRequest(existing: Sponsorship, profileId: string, sponsorId: string, monthlyTiyin: bigint) {
    if (existing.sponsorId !== sponsorId || existing.profileId !== profileId || existing.monthlyTiyin !== monthlyTiyin)
      throw new ConflictException('SPONSORSHIP_REQUEST_CONFLICT');
    return existing;
  }

  private async reserve(requestId: string, profileId: string, actor: Actor, monthlyTiyin: bigint) {
    const where = { id: requestId };
    const reserve = () => this.db.atomic(async (tx) => {
      const existing = await tx.sponsorship.findUnique({ where });
      if (existing) return this.matchRequest(existing, profileId, actor.id, monthlyTiyin);

      const profile = await tx.orphanProfile.findFirst({
        where: { id: profileId, publishedAt: { not: null }, verificationLevel: 5 },
        select: { fund: { select: { bankAccount: true } } },
      });
      if (!profile) throw new NotFoundException('ORPHAN_PROFILE_NOT_FOUND');
      if (await tx.sponsorship.findUnique({
        where: { profileId_activeSponsorId: { profileId, activeSponsorId: actor.id } },
      })) throw new ConflictException('SPONSORSHIP_ALREADY_EXISTS');

      const pending = await tx.sponsorship.create({ data: {
        id: requestId, sponsorId: actor.id, activeSponsorId: actor.id, profileId,
        monthlyTiyin, fundBankAccount: profile.fund.bankAccount,
      } });
      await audit(tx, 'SPONSORSHIP_REQUESTED', pending.id, actor.id);
      return pending;
    });
    try {
      return await reserve();
    } catch (error) {
      if (!(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== 'P2002') throw error;
      const existing = await this.db.sponsorship.findUnique({ where });
      if (!existing) throw new ConflictException('SPONSORSHIP_ALREADY_EXISTS');
      return this.matchRequest(existing, profileId, actor.id, monthlyTiyin);
    }
  }

  async start(profileId: string, actor: Actor, dto: StartSponsorshipDto) {
    devOnly();
    const monthlyTiyin = BigInt(dto.monthlyTiyin);
    if (monthlyTiyin < 100000n) throw new BadRequestException('SPONSORSHIP_AMOUNT_TOO_LOW');
    const sponsorship = await this.reserve(dto.requestId, profileId, actor, monthlyTiyin);
    if (sponsorship.status === 'PENDING') {
      const providerSubscriptionId = await this.provider.start({
        requestId: sponsorship.id, fundBankAccount: sponsorship.fundBankAccount, monthlyTiyin,
      });
      await this.db.atomic(async (tx) => {
        const activated = await tx.sponsorship.updateMany({
          where: { id: sponsorship.id, status: 'PENDING' }, data: { status: 'ACTIVE', providerSubscriptionId },
        });
        if (activated.count) await audit(tx, 'SPONSORSHIP_ACTIVATED', sponsorship.id, actor.id);
      });
    }

    return jsonSafe(await this.db.sponsorship.findUniqueOrThrow({
      where: { id: sponsorship.id }, select: sponsorshipFields,
    }));
  }

  async cancel(id: string, actor: Actor) {
    devOnly();
    const sponsorship = await this.requireOwner(this.db, id, actor);
    if (sponsorship.status === 'CANCELLED') return { status: sponsorship.status };
    if (!sponsorship.providerSubscriptionId) throw new ConflictException('SPONSORSHIP_PENDING');
    await this.provider.cancel(sponsorship.providerSubscriptionId);
    await this.db.atomic(async (tx) => {
      const cancelled = await tx.sponsorship.updateMany({
        where: { id, status: 'ACTIVE' },
        data: { status: 'CANCELLED', activeSponsorId: null, cancelledAt: this.clock.now() },
      });
      if (cancelled.count) await audit(tx, 'SPONSORSHIP_CANCELLED', id, actor.id);
    });
    return { status: 'CANCELLED' };
  }

  publishReport(profileId: string, actor: Actor, dto: SponsorshipReportDto) {
    return this.db.atomic(async (tx) => {
      const profile = await requireStaffProfile(tx, profileId, actor);
      if (!profile.publishedAt) throw new ConflictException('ORPHAN_PROFILE_UNPUBLISHED');
      const report = await tx.sponsorshipReport.create({
        data: { profileId, ...dto, spentTiyin: BigInt(dto.spentTiyin) }, select: reportFields,
      });
      await audit(tx, 'SPONSORSHIP_REPORT_PUBLISHED', report.id, actor.id);
      return jsonSafe(report);
    });
  }

  sponsorReports(id: string, actor: Actor) {
    return this.db.atomic(async (tx) => {
      const { profileId, createdAt, cancelledAt } = await this.requireOwner(tx, id, actor);
      return jsonSafe(await tx.sponsorshipReport.findMany({
        where: {
          profileId,
          publishedAt: { gte: createdAt, ...(cancelledAt ? { lte: cancelledAt } : {}) },
        },
        orderBy: [{ year: 'desc' }, { quarter: 'desc' }], take: 100, select: reportFields,
      }));
    });
  }

  sponsorMessages(id: string, actor: Actor) {
    return this.db.atomic(async (tx) => {
      await this.requireOwner(tx, id, actor);
      return tx.sponsorshipMessage.findMany({
        where: { sponsorshipId: id }, orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
        take: 100, select: messageFields,
      });
    });
  }

  message(id: string, actor: Actor, dto: SponsorshipMessageDto) {
    return this.db.atomic(async (tx) => {
      const sponsorship = await this.requireOwner(tx, id, actor);
      if (sponsorship.status !== 'ACTIVE') throw new ConflictException('SPONSORSHIP_INACTIVE');
      const pending = await tx.sponsorshipMessage.findFirst({
        where: { sponsorshipId: id, topic: dto.topic, response: null }, select: messageFields,
      });
      if (pending) return pending;
      return tx.sponsorshipMessage.create({ data: { sponsorshipId: id, topic: dto.topic }, select: messageFields });
    });
  }

  fundMessages(profileId: string, actor: Actor) {
    return this.db.atomic(async (tx) => {
      await requireStaffProfile(tx, profileId, actor);
      await audit(tx, 'SPONSORSHIP_FUND_INBOX_VIEWED', profileId, actor.id);
      return tx.sponsorshipMessage.findMany({
        where: { sponsorship: { profileId } }, orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
        take: 100, select: messageFields,
      });
    });
  }

  respond(id: string, actor: Actor, dto: SponsorshipResponseDto) {
    return this.db.atomic(async (tx) => {
      const message = await tx.sponsorshipMessage.findUniqueOrThrow({
        where: { id }, select: { response: true, sponsorship: { select: { profileId: true } } },
      });
      await requireStaffProfile(tx, message.sponsorship.profileId, actor);
      if (message.response && message.response !== dto.response) throw new ConflictException('MESSAGE_ALREADY_ANSWERED');
      if (message.response) return tx.sponsorshipMessage.findUniqueOrThrow({ where: { id }, select: messageFields });
      const response = await tx.sponsorshipMessage.update({
        where: { id }, data: { response: dto.response, respondedAt: this.clock.now() }, select: messageFields,
      });
      await audit(tx, 'SPONSORSHIP_FUND_RESPONSE', id, actor.id);
      return response;
    });
  }
}

@ApiTags('sponsorships')
@ApiBearerAuth()
@Controller('orphans')
export class SponsorshipsController {
  constructor(private readonly service: Sponsorships) {}

  @Get('sponsorships/me')
  mine(@CurrentActor() actor: Actor) { return this.service.mine(actor); }

  @Post(':id/sponsorships')
  start(@Param('id', ParseUUIDPipe) id: string, @CurrentActor() actor: Actor, @Body() dto: StartSponsorshipDto) {
    return this.service.start(id, actor, dto);
  }

  @Post('sponsorships/:id/cancel')
  cancel(@Param('id', ParseUUIDPipe) id: string, @CurrentActor() actor: Actor) { return this.service.cancel(id, actor); }

  @Post(':id/reports')
  publishReport(@Param('id', ParseUUIDPipe) id: string, @CurrentActor() actor: Actor, @Body() dto: SponsorshipReportDto) {
    return this.service.publishReport(id, actor, dto);
  }

  @Get('sponsorships/:id/reports')
  reports(@Param('id', ParseUUIDPipe) id: string, @CurrentActor() actor: Actor) { return this.service.sponsorReports(id, actor); }

  @Get('sponsorships/:id/messages')
  messages(@Param('id', ParseUUIDPipe) id: string, @CurrentActor() actor: Actor) { return this.service.sponsorMessages(id, actor); }

  @Post('sponsorships/:id/messages')
  message(@Param('id', ParseUUIDPipe) id: string, @CurrentActor() actor: Actor, @Body() dto: SponsorshipMessageDto) {
    return this.service.message(id, actor, dto);
  }

  @Get('staff/:id/messages')
  fundMessages(@Param('id', ParseUUIDPipe) id: string, @CurrentActor() actor: Actor) { return this.service.fundMessages(id, actor); }

  @Patch('staff/messages/:id')
  respond(@Param('id', ParseUUIDPipe) id: string, @CurrentActor() actor: Actor, @Body() dto: SponsorshipResponseDto) {
    return this.service.respond(id, actor, dto);
  }
}
