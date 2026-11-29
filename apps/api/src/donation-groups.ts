import {
  Body,
  ConflictException,
  Controller,
  Get,
  Injectable,
  Module,
  Param,
  ParseUUIDPipe,
  Post,
} from '@nestjs/common';
import { ApiBearerAuth, ApiProperty, ApiTags, OmitType } from '@nestjs/swagger';
import type { DonationGroupKind, Prisma } from '@prisma/client';
import { IsIn, IsString, IsUUID, Length, Matches } from 'class-validator';
import { randomBytes } from 'node:crypto';
import { CurrentActor } from './auth';
import { Actor, audit, Clock, Database, jsonSafe } from './core';
import { DonationsModule, DonationsService } from './donations';
import { DonationDto } from './dto';

const groupKinds = ['FAMILY', 'TEAM'] satisfies DonationGroupKind[];

class DonationGroupDto {
  @ApiProperty() @IsString() @Length(2, 120) name!: string;
  @ApiProperty({ enum: groupKinds }) @IsIn(groupKinds) kind!: DonationGroupKind;
  @ApiProperty() @IsUUID() campaignId!: string;
}

class JoinDonationGroupDto {
  @ApiProperty() @Matches(/^[A-Za-z0-9_-]{32}$/) code!: string;
}

class GroupDonationDto extends OmitType(DonationDto, ['campaignId']) {}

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
      const campaign = await tx.campaign.findUniqueOrThrow({
        where: { id: dto.campaignId },
      });
      if (
        campaign.state !== 'COLLECTING' ||
        campaign.deadline <= this.clock.now() ||
        campaign.collectedTiyin >= campaign.targetTiyin
      )
        throw new ConflictException('COLLECTION_CLOSED');
      const group = await tx.donationGroup.create({
        data: {
          ...dto,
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
        where: { groupId: id, campaignId: group.campaignId, status: 'PAID' },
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
    return this.donations.create(
      { ...dto, campaignId: group.campaignId },
      actor,
      id,
    );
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
}

@Module({
  imports: [DonationsModule],
  controllers: [DonationGroupsController],
  providers: [DonationGroups],
})
export class DonationGroupsModule {}
