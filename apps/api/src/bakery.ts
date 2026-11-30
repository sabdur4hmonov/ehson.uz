import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  ForbiddenException,
  Get,
  Header,
  Injectable,
  Module,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
} from '@nestjs/common';
import { ApiBearerAuth, ApiProperty, ApiTags } from '@nestjs/swagger';
import { MIN_DONATION_TIYIN } from '@ehson/shared';
import type { CampaignState } from '@prisma/client';
import { IsBoolean, IsString, IsUUID, Length, Matches } from 'class-validator';
import { createHash, randomBytes } from 'node:crypto';
import { CurrentActor, Public, Roles } from './auth';
import {
  Actor,
  Clock,
  Database,
  audit,
  jsonSafe,
  requireIndependentReviewer,
} from './core';
import { PayoutService, PayoutsModule } from './payouts';

class BakeryOfferDto {
  @ApiProperty() @IsUUID() campaignId!: string;
  @ApiProperty() @IsString() @Length(2, 100) itemName!: string;
  @ApiProperty() @Matches(/^[1-9][0-9]{0,14}$/) unitPriceTiyin!: string;
}

class BakeryActivationDto {
  @ApiProperty() @IsBoolean() active!: boolean;
}

class BakeryScanDto {
  @ApiProperty() @Matches(/^[A-Za-z0-9_-]{32}$/) code!: string;
}

class BakerySettlementDto {
  @ApiProperty() @Matches(/^20[0-9]{2}-(0[1-9]|1[0-2])$/) month!: string;
}

const digest = (code: string) =>
  createHash('sha256').update(code).digest('hex');
const prepaid = (state: CampaignState) =>
  state === 'CLOSED' || state === 'REPORTED';
const publicStates: CampaignState[] = [
  'ANNOUNCED',
  'COLLECTING',
  'CLOSED',
  'REPORTED',
];
const voucherDuration = 60 * 60_000;

@Injectable()
class Bakery {
  constructor(
    private readonly db: Database,
    private readonly clock: Clock,
    private readonly payouts: PayoutService,
  ) {}

  async catalog() {
    const now = this.clock.now();
    const offers = await this.db.bakeryOffer.findMany({
      where: { active: true, campaign: { state: { in: publicStates } } },
      orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
      take: 50,
      select: {
        id: true,
        itemName: true,
        unitPriceTiyin: true,
        payee: { select: { name: true } },
        campaign: {
          select: {
            id: true,
            state: true,
            title: true,
            region: true,
            collectedTiyin: true,
            zakatCollectedTiyin: true,
          },
        },
      },
    });
    const counts = await this.db.bakeryVoucher.groupBy({
      by: ['offerId'],
      where: {
        offerId: { in: offers.map(({ id }) => id) },
        OR: [{ redeemedAt: { not: null } }, { expiresAt: { gt: now } }],
      },
      _count: { id: true },
    });
    const inUse = new Map(
      counts.map(({ offerId, _count }) => [offerId, BigInt(_count.id)]),
    );
    return jsonSafe(
      offers.map(({ campaign, payee, ...offer }) => {
        const capacity =
          (campaign.collectedTiyin - campaign.zakatCollectedTiyin) /
          offer.unitPriceTiyin;
        const remaining = capacity - (inUse.get(offer.id) ?? 0n);
        return {
          ...offer,
          bakery: payee.name,
          campaignId: campaign.id,
          title: campaign.title,
          region: campaign.region,
          collecting: campaign.state === 'COLLECTING',
          redeemable: prepaid(campaign.state),
          remaining: prepaid(campaign.state) && remaining > 0n ? remaining : 0n,
        };
      }),
    );
  }

  create(actor: Actor, dto: BakeryOfferDto) {
    return this.db.atomic(async (tx) => {
      const campaign = await tx.campaign.findUniqueOrThrow({
        where: { id: dto.campaignId },
        include: {
          payee: {
            select: {
              type: true,
              contactUser: { select: { myidVerified: true } },
            },
          },
        },
      });
      requireIndependentReviewer(campaign, actor.id);
      if (
        campaign.category !== 'FOOD' ||
        !['APPROVED', 'ANNOUNCED'].includes(campaign.state) ||
        campaign.zakatEligible ||
        !campaign.payeeId ||
        campaign.payee?.type !== 'VENDOR' ||
        campaign.payee.contactUser?.myidVerified !== true
      )
        throw new ConflictException('BAKERY_CAMPAIGN_INELIGIBLE');
      const unitPriceTiyin = BigInt(dto.unitPriceTiyin);
      if (
        unitPriceTiyin < MIN_DONATION_TIYIN ||
        campaign.targetTiyin % unitPriceTiyin !== 0n ||
        dto.itemName.trim().length < 2
      )
        throw new BadRequestException('BAKERY_ITEM_INVALID');
      const offer = await tx.bakeryOffer.create({
        data: {
          campaignId: campaign.id,
          payeeId: campaign.payeeId,
          itemName: dto.itemName.trim(),
          unitPriceTiyin,
        },
        select: { id: true },
      });
      await audit(tx, 'BAKERY_OFFER_CREATED', offer.id, actor.id);
      return offer;
    });
  }

  activation(id: string, actor: Actor, active: boolean) {
    return this.db.atomic(async (tx) => {
      const offer = await tx.bakeryOffer.findUniqueOrThrow({
        where: { id },
        select: { campaign: { select: { beneficiaryId: true } } },
      });
      requireIndependentReviewer(offer.campaign, actor.id);
      const changed = await tx.bakeryOffer.update({
        where: { id },
        data: { active },
        select: { active: true },
      });
      await audit(tx, 'BAKERY_OFFER_UPDATED', id, actor.id, { active });
      return changed;
    });
  }

  claim(id: string, actor: Actor) {
    return this.db.atomic(async (tx) => {
      const offer = await tx.bakeryOffer.findFirstOrThrow({
        where: { id, active: true },
        include: { campaign: true },
      });
      if (
        !prepaid(offer.campaign.state) ||
        offer.campaign.payeeId !== offer.payeeId
      )
        throw new ConflictException('BAKERY_NOT_PREPAID');
      const now = this.clock.now();
      const key = { offerId: id, claimantId: actor.id };
      const prior = await tx.bakeryVoucher.findUnique({
        where: { offerId_claimantId: key },
      });
      if (prior?.redeemedAt)
        throw new ConflictException('BAKERY_ALREADY_REDEEMED');
      if (!prior || prior.expiresAt <= now) {
        const reserved = await tx.bakeryVoucher.count({
          where: {
            offerId: id,
            OR: [{ redeemedAt: { not: null } }, { expiresAt: { gt: now } }],
          },
        });
        const capacity =
          (offer.campaign.collectedTiyin - offer.campaign.zakatCollectedTiyin) /
          offer.unitPriceTiyin;
        if (BigInt(reserved) >= capacity)
          throw new ConflictException('BAKERY_OUT_OF_STOCK');
      }
      const code = randomBytes(24).toString('base64url');
      const expiresAt =
        prior && prior.expiresAt > now
          ? prior.expiresAt
          : new Date(+now + voucherDuration);
      const values = { codeHash: digest(code), expiresAt };
      const voucher = await tx.bakeryVoucher.upsert({
        where: { offerId_claimantId: key },
        create: { ...key, ...values },
        update: values,
        select: { id: true },
      });
      await audit(tx, 'BAKERY_VOUCHER_ISSUED', voucher.id, actor.id);
      return { code, expiresAt };
    });
  }

  redeem(actor: Actor, code: string) {
    if (!actor.myidVerified)
      throw new ForbiddenException('IDENTITY_UNVERIFIED');
    return this.db.atomic(async (tx) => {
      const voucher = await tx.bakeryVoucher.findFirst({
        where: {
          codeHash: digest(code),
          offer: { payee: { contactUserId: actor.id, type: 'VENDOR' } },
        },
        include: { offer: { include: { campaign: true } } },
      });
      if (!voucher || voucher.claimantId === actor.id)
        throw new NotFoundException('BAKERY_VOUCHER_NOT_FOUND');
      const now = this.clock.now();
      if (
        !voucher.offer.active ||
        !prepaid(voucher.offer.campaign.state) ||
        voucher.offer.campaign.payeeId !== voucher.offer.payeeId ||
        voucher.redeemedAt ||
        voucher.expiresAt <= now
      )
        throw new ConflictException('BAKERY_VOUCHER_UNAVAILABLE');
      await tx.bakeryVoucher.update({
        where: { id: voucher.id },
        data: { redeemedAt: now },
      });
      await audit(tx, 'BAKERY_VOUCHER_REDEEMED', voucher.id, actor.id);
      return { itemName: voucher.offer.itemName, redeemedAt: now };
    });
  }

  async operator(actor: Actor) {
    const count = actor.myidVerified
      ? await this.db.bakeryOffer.count({
          where: {
            active: true,
            payee: { contactUserId: actor.id, type: 'VENDOR' },
          },
        })
      : 0;
    return { canScan: count > 0 };
  }

  async staff() {
    const [offers, campaigns] = await Promise.all([
      this.db.bakeryOffer.findMany({
        orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
        take: 50,
        select: {
          id: true,
          itemName: true,
          unitPriceTiyin: true,
          active: true,
          payee: { select: { name: true } },
          campaign: { select: { id: true, title: true, state: true } },
          settlements: {
            orderBy: { month: 'desc' },
            take: 12,
            select: {
              month: true,
              redeemedCount: true,
              payout: { select: { id: true, status: true, amountTiyin: true } },
            },
          },
        },
      }),
      this.db.campaign.findMany({
        where: {
          bakeryOffer: null,
          category: 'FOOD',
          zakatEligible: false,
          state: { in: ['APPROVED', 'ANNOUNCED'] },
          payee: { type: 'VENDOR', contactUser: { myidVerified: true } },
        },
        orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
        take: 100,
        select: { id: true, title: true, payee: { select: { name: true } } },
      }),
    ]);
    return jsonSafe({ offers, campaigns });
  }

  settle(id: string, actor: Actor, month: string) {
    const [year, monthNumber] = month.split('-').map(Number);
    const end = new Date(Date.UTC(year, monthNumber, 1, -5));
    if (end > this.clock.now())
      throw new ConflictException('BAKERY_MONTH_OPEN');
    const start = new Date(Date.UTC(year, monthNumber - 1, 1, -5));
    return this.db.atomic(async (tx) => {
      const offer = await tx.bakeryOffer.findUniqueOrThrow({
        where: { id },
        include: { campaign: { select: { beneficiaryId: true } } },
      });
      requireIndependentReviewer(offer.campaign, actor.id);
      const key = { offerId: id, month };
      const existing = await tx.bakerySettlement.findUnique({
        where: { offerId_month: key },
        select: { payoutId: true, redeemedCount: true },
      });
      if (existing) return existing;
      const redeemedCount = await tx.bakeryVoucher.count({
        where: { offerId: id, redeemedAt: { gte: start, lt: end } },
      });
      if (!redeemedCount) throw new ConflictException('BAKERY_NO_REDEMPTIONS');
      const payout = await this.payouts.reserve(
        tx,
        actor,
        offer.campaignId,
        BigInt(redeemedCount) * offer.unitPriceTiyin,
        0n,
        id,
      );
      return tx.bakerySettlement.create({
        data: { ...key, redeemedCount, payoutId: payout.id },
        select: { payoutId: true, redeemedCount: true },
      });
    });
  }
}

@ApiTags('bakery')
@ApiBearerAuth()
@Controller('bakery')
class BakeryController {
  constructor(private readonly service: Bakery) {}

  @Public() @Get('offers') catalog() {
    return this.service.catalog();
  }

  @Header('Cache-Control', 'private, no-store')
  @Post('offers/:id/claim')
  claim(@Param('id', ParseUUIDPipe) id: string, @CurrentActor() actor: Actor) {
    return this.service.claim(id, actor);
  }

  @Get('operator') operator(@CurrentActor() actor: Actor) {
    return this.service.operator(actor);
  }

  @Post('redeem') redeem(
    @CurrentActor() actor: Actor,
    @Body() dto: BakeryScanDto,
  ) {
    return this.service.redeem(actor, dto.code);
  }

  @Roles('ADMIN') @Get('staff') staff() {
    return this.service.staff();
  }

  @Roles('ADMIN') @Post('staff/offers') create(
    @CurrentActor() actor: Actor,
    @Body() dto: BakeryOfferDto,
  ) {
    return this.service.create(actor, dto);
  }

  @Roles('ADMIN')
  @Patch('staff/offers/:id')
  activation(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentActor() actor: Actor,
    @Body() dto: BakeryActivationDto,
  ) {
    return this.service.activation(id, actor, dto.active);
  }

  @Roles('ADMIN')
  @Post('staff/offers/:id/settlements')
  settle(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentActor() actor: Actor,
    @Body() dto: BakerySettlementDto,
  ) {
    return this.service.settle(id, actor, dto.month);
  }
}

@Module({
  imports: [PayoutsModule],
  providers: [Bakery],
  controllers: [BakeryController],
})
export class BakeryModule {}
