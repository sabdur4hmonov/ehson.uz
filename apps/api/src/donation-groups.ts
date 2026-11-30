import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Get,
  Header,
  Injectable,
  Module,
  Param,
  ParseIntPipe,
  ParseUUIDPipe,
  Post,
  Query,
  StreamableFile,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiProperty,
  ApiPropertyOptional,
  ApiTags,
  OmitType,
} from '@nestjs/swagger';
import { locales, type Locale } from '@ehson/shared';
import type { DonationGroupKind, Prisma } from '@prisma/client';
import {
  IsIn,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Matches,
} from 'class-validator';
import { randomBytes } from 'node:crypto';
import { CurrentActor } from './auth';
import { renderCompanyReport } from './company-report';
import { Actor, audit, Clock, Database, jsonSafe } from './core';
import { DonationsModule, DonationsService } from './donations';
import { DonationDto } from './dto';

const groupKinds = ['FAMILY', 'TEAM', 'COMPANY'] satisfies DonationGroupKind[];

class DonationGroupDto {
  @ApiProperty() @IsString() @Length(2, 120) name!: string;
  @ApiProperty({ enum: groupKinds }) @IsIn(groupKinds) kind!: DonationGroupKind;
  @ApiPropertyOptional() @IsOptional() @IsUUID() campaignId?: string;
}

class JoinDonationGroupDto {
  @ApiProperty() @Matches(/^[A-Za-z0-9_-]{32}$/) code!: string;
}

class GroupDonationDto extends OmitType(DonationDto, ['campaignId']) {
  @ApiPropertyOptional() @IsOptional() @IsUUID() campaignId?: string;
}

class AnnualReportQuery {
  @ApiPropertyOptional({ enum: [...locales] })
  @IsOptional()
  @IsIn(locales)
  locale?: Locale;
}

const groupFields = {
  id: true,
  name: true,
  kind: true,
  createdAt: true,
  ownerId: true,
  inviteCode: true,
  campaignId: true,
  campaign: {
    select: { title: true, state: true, deadline: true, zakatEligible: true },
  },
} satisfies Prisma.DonationGroupSelect;

@Injectable()
class DonationGroups {
  constructor(
    private readonly db: Database,
    private readonly clock: Clock,
    private readonly donations: DonationsService,
  ) {}

  async list(actor: Actor) {
    const groups = await this.db.donationGroup.findMany({
      where: { members: { some: { userId: actor.id } } },
      orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
      take: 100,
      select: groupFields,
    });
    return groups.map(({ ownerId, inviteCode, ...group }) => ({
      ...group,
      owned: ownerId === actor.id,
      inviteCode: ownerId === actor.id ? inviteCode : undefined,
    }));
  }

  create(actor: Actor, dto: DonationGroupDto) {
    return this.db.atomic(async (tx) => {
      const campaignId = dto.campaignId ?? null;
      if ((dto.kind === 'COMPANY') !== (campaignId === null))
        throw new BadRequestException('DONATION_GROUP_CAMPAIGN_MISMATCH');
      if (campaignId) {
        const campaign = await tx.campaign.findUniqueOrThrow({
          where: { id: campaignId },
        });
        if (
          campaign.state !== 'COLLECTING' ||
          campaign.deadline <= this.clock.now() ||
          campaign.collectedTiyin >= campaign.targetTiyin
        )
          throw new ConflictException('COLLECTION_CLOSED');
      }
      const group = await tx.donationGroup.create({
        data: {
          ...dto,
          campaignId,
          ownerId: actor.id,
          inviteCode: randomBytes(24).toString('base64url'),
          members: { create: { userId: actor.id } },
        },
        select: { id: true, inviteCode: true },
      });
      await audit(tx, 'DONATION_GROUP_CREATED', group.id, actor.id);
      return group;
    });
  }

  join(actor: Actor, dto: JoinDonationGroupDto) {
    return this.db.atomic(async (tx) => {
      const group = await tx.donationGroup.findUniqueOrThrow({
        where: { inviteCode: dto.code },
        select: { id: true },
      });
      const member = await tx.donationGroupMember.createMany({
        data: [{ groupId: group.id, userId: actor.id }],
        skipDuplicates: true,
      });
      if (member.count)
        await audit(tx, 'DONATION_GROUP_JOINED', group.id, actor.id);
      return group;
    });
  }

  detail(id: string, actor: Actor) {
    return this.db.atomic(async (tx) => {
      const group = await tx.donationGroup.findFirstOrThrow({
        where: { id, members: { some: { userId: actor.id } } },
        select: groupFields,
      });
      const { ownerId, inviteCode, ...publicFields } = group;
      const totals = await tx.donation.groupBy({
        by: ['type'],
        where: {
          groupId: id,
          ...(group.campaignId && { campaignId: group.campaignId }),
          status: 'PAID',
        },
        _sum: { amountTiyin: true },
      });
      const total = totals.reduce(
        (sum, item) => sum + (item._sum.amountTiyin ?? 0n),
        0n,
      );
      const zakat =
        totals.find(({ type }) => type === 'ZAKAT')?._sum.amountTiyin ?? 0n;
      return jsonSafe({
        ...publicFields,
        paidTiyin: total,
        zakatTiyin: zakat,
        owned: ownerId === actor.id,
        inviteCode: ownerId === actor.id ? inviteCode : undefined,
      });
    });
  }

  async donate(id: string, actor: Actor, dto: GroupDonationDto) {
    const group = await this.db.donationGroup.findFirstOrThrow({
      where: { id, members: { some: { userId: actor.id } } },
      select: { campaignId: true },
    });
    const campaignId = group.campaignId ?? dto.campaignId;
    if (!campaignId || (dto.campaignId && dto.campaignId !== campaignId))
      throw new BadRequestException('DONATION_GROUP_CAMPAIGN_MISMATCH');
    return this.donations.create({ ...dto, campaignId }, actor, id);
  }

  async annualReport(id: string, actor: Actor, year: number, locale: Locale) {
    const currentYear = Number(
      new Intl.DateTimeFormat('en', {
        year: 'numeric',
        timeZone: 'Asia/Tashkent',
      }).format(this.clock.now()),
    );
    if (!Number.isInteger(year) || year < 2000 || year > currentYear)
      throw new BadRequestException('DONATION_REPORT_YEAR_INVALID');
    const allocatedAt = {
      gte: new Date(Date.UTC(year, 0, 1, -5)),
      lt: new Date(Date.UTC(year + 1, 0, 1, -5)),
    };
    const report = await this.db.atomic(async (tx) => {
      const group = await tx.donationGroup.findFirstOrThrow({
        where: { id, ownerId: actor.id, kind: 'COMPANY' },
        select: { name: true },
      });
      const totals = await tx.donation.groupBy({
        by: ['campaignId', 'type'],
        where: { groupId: id, status: 'PAID', allocatedAt },
        _sum: { amountTiyin: true },
      });
      const campaigns = await tx.campaign.findMany({
        where: { id: { in: totals.map((entry) => entry.campaignId) } },
        select: { id: true, title: true },
        orderBy: [{ title: 'asc' }, { id: 'asc' }],
      });
      const byCampaign = new Map(
        campaigns.map(({ id, title }) => [
          id,
          { name: title, sadaqa: 0n, zakat: 0n },
        ]),
      );
      for (const { campaignId, type, _sum } of totals) {
        const campaign = byCampaign.get(campaignId)!;
        if (type === 'ZAKAT') campaign.zakat += _sum.amountTiyin ?? 0n;
        else campaign.sadaqa += _sum.amountTiyin ?? 0n;
      }
      await audit(tx, 'COMPANY_REPORT_DOWNLOADED', id, actor.id, { year });
      return { name: group.name, year, campaigns: [...byCampaign.values()] };
    });
    return new StreamableFile(await renderCompanyReport(report, locale), {
      type: 'application/pdf',
      disposition: `attachment; filename="ehson-${year}.pdf"`,
    });
  }
}

@ApiTags('donation-groups')
@ApiBearerAuth()
@Controller('donation-groups')
class DonationGroupsController {
  constructor(private readonly groups: DonationGroups) {}
  @Get() list(@CurrentActor() actor: Actor) {
    return this.groups.list(actor);
  }
  @Post() create(@CurrentActor() actor: Actor, @Body() dto: DonationGroupDto) {
    return this.groups.create(actor, dto);
  }
  @Post('join') join(
    @CurrentActor() actor: Actor,
    @Body() dto: JoinDonationGroupDto,
  ) {
    return this.groups.join(actor, dto);
  }

  @Get(':id') detail(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentActor() actor: Actor,
  ) {
    return this.groups.detail(id, actor);
  }

  @Post(':id/donations') donate(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentActor() actor: Actor,
    @Body() dto: GroupDonationDto,
  ) {
    return this.groups.donate(id, actor, dto);
  }
  @Header('Cache-Control', 'private, no-store')
  @Get(':id/annual-report/:year')
  annualReport(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('year', ParseIntPipe) year: number,
    @CurrentActor() actor: Actor,
    @Query() query: AnnualReportQuery,
  ) {
    return this.groups.annualReport(id, actor, year, query.locale ?? 'uz-Latn');
  }
}

@Module({
  imports: [DonationsModule],
  controllers: [DonationGroupsController],
  providers: [DonationGroups],
})
export class DonationGroupsModule {}
