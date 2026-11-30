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
  Post,
  Query,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { ApiBearerAuth, ApiProperty, ApiTags } from '@nestjs/swagger';
import { Prisma, type Campaign, type Donation } from '@prisma/client';
import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import { IsIn, IsOptional, IsUUID, Matches } from 'class-validator';
import { formatMoney, validateDonation, type Locale } from '@ehson/shared';
import { CurrentActor, Public, Roles } from './auth';
import { CampaignService, CampaignsModule } from './campaigns';
import { Actor, audit, Clock, Database, devOnly, jsonSafe, requiredSecret } from './core';
import { DonationDto } from './dto';

type ProviderName = NonNullable<DonationDto['provider']>;
type PaymentInput = { id: string; fundAccount: string; amountTiyin: bigint };

export interface PaymentProvider {
  create(
    input: PaymentInput,
  ): Promise<{ providerTxId: string; paymentUrl: string }>;
  verify(providerTxId: string, token: string): void;
}

@Injectable()
export class MockPaymentProvider implements PaymentProvider {
  private token(providerTxId: string) {
    return createHmac('sha256', requiredSecret('MOCK_PAYMENT_SECRET'))
      .update(providerTxId)
      .digest('hex');
  }

  async create({ id }: PaymentInput) {
    devOnly();
    const base = process.env.PUBLIC_API_URL ?? 'http://localhost:3001';
    const url = new URL('/donations/mock/' + id, base);
    url.searchParams.set('token', this.token(id));
    return { providerTxId: id, paymentUrl: url.toString() };
  }

  verify(providerTxId: string, token: string) {
    devOnly();
    if (
      typeof token !== 'string' ||
      !/^[0-9a-f]{64}$/.test(token) ||
      !timingSafeEqual(
        Buffer.from(token),
        Buffer.from(this.token(providerTxId)),
      )
    ) {
      throw new UnauthorizedException('PAYMENT_AUTH_REQUIRED');
    }
  }

  chargeScheduled({ fundAccount }: PaymentInput) {
    devOnly();
    if (!/^\d{20}$/.test(fundAccount)) throw new ConflictException('FUND_ACCOUNT_INVALID');
  }
}

abstract class UnavailableProvider implements PaymentProvider {
  async create(): Promise<never> {
    throw new ServiceUnavailableException('PAYMENT_PROVIDER_UNAVAILABLE');
  }
  verify(): never {
    throw new ServiceUnavailableException('PAYMENT_PROVIDER_UNAVAILABLE');
  }
}
// TODO: Implement merchant routing and authenticated callbacks after provider onboarding.
export class ClickProvider extends UnavailableProvider {}
export class PaymeProvider extends UnavailableProvider {}
export class UzumProvider extends UnavailableProvider {}

class CallbackDto {
  @ApiProperty() @IsUUID() providerTxId!: string;
  @ApiProperty() @Matches(/^[0-9a-f]{64}$/) token!: string;
}

class DonationResolutionDto {
  @ApiProperty({ enum: ['REFUND', 'REALLOCATE'] })
  @IsIn(['REFUND', 'REALLOCATE'])
  action!: 'REFUND' | 'REALLOCATE';

  @ApiProperty({ required: false })
  @IsOptional()
  @IsUUID()
  targetCampaignId?: string;
}

const mockCopy = {
  'uz-Latn': {
    title: 'Sinov to‘lovi',
    confirm: 'Sinov ehsonini tasdiqlash',
    paid: 'Sinov ehsoni qabul qilindi',
  },
  'uz-Cyrl': {
    title: 'Синов тўлови',
    confirm: 'Синов эҳсонини тасдиқлаш',
    paid: 'Синов эҳсони қабул қилинди',
  },
  ru: {
    title: 'Тестовый платёж',
    confirm: 'Подтвердить тестовое пожертвование',
    paid: 'Тестовое пожертвование принято',
  },
};

@Injectable()
export class DonationsService {
  private readonly providers: Record<ProviderName, PaymentProvider>;
  constructor(
    private readonly db: Database,
    private readonly clock: Clock,
    private readonly mock: MockPaymentProvider,
    private readonly campaigns: CampaignService,
  ) {
    this.providers = {
      mock,
      click: new ClickProvider(),
      payme: new PaymeProvider(),
      uzum: new UzumProvider(),
    };
  }

  async create(dto: DonationDto, actor?: Actor, groupId?: string) {
    const provider = dto.provider ?? 'mock';
    const id = randomUUID();
    const amountTiyin = BigInt(dto.amountTiyin);
    const fundAccount = await this.db.atomic(async (tx) => {
      if (groupId && (!actor || !(await tx.donationGroupMember.count({
        where: {
          groupId,
          userId: actor.id,
          group: { OR: [{ campaignId: dto.campaignId }, { kind: 'COMPANY' }] },
        },
      })))) throw new NotFoundException('DONATION_GROUP_NOT_FOUND');
      const campaign = await tx.campaign.findUniqueOrThrow({
        where: { id: dto.campaignId },
        include: { fund: true, bakeryOffer: { select: { unitPriceTiyin: true } } },
      });
      if (
        campaign.deadline <= this.clock.now() ||
        campaign.collectedTiyin >= campaign.targetTiyin
      )
        throw new ConflictException('COLLECTION_CLOSED');
      const result = validateDonation({ ...campaign, ...dto, amountTiyin });
      if (!result.ok) throw new BadRequestException(result.error);
      if (campaign.bakeryOffer &&
          (dto.type !== 'SADAQA' || amountTiyin % campaign.bakeryOffer.unitPriceTiyin !== 0n))
        throw new BadRequestException('BAKERY_DONATION_UNITS_REQUIRED');
      await tx.donation.create({
        data: {
          id,
          amountTiyin,
          campaignId: campaign.id,
          groupId,
          donorId: actor?.id,
          type: dto.type,
          anonymous: result.anonymous,
          provider,
          providerTxId: provider === 'mock' ? id : undefined,
        },
      });
      return campaign.fund.bankAccount;
    });
    const setup = await this.providers[provider].create({ id, amountTiyin, fundAccount });
    const donation = await this.db.donation.update({
      where: { id },
      data: setup,
      select: { status: true },
    });
    return { id, paymentUrl: setup.paymentUrl, status: donation.status };
  }

  async applyScheduledMockCharge(
    tx: Prisma.TransactionClient,
    campaign: Campaign & { fund: { bankAccount: string } },
    plan: { userId: string; amountTiyin: bigint },
    billingMonth: string,
    now: Date,
  ) {
    const id = randomUUID();
    this.mock.chargeScheduled({ id, amountTiyin: plan.amountTiyin, fundAccount: campaign.fund.bankAccount });
    const donation = await tx.donation.create({ data: {
      id, amountTiyin: plan.amountTiyin, campaignId: campaign.id, donorId: plan.userId,
      planId: plan.userId, billingMonth, anonymous: true, provider: 'mock', providerTxId: id, type: 'SADAQA',
    } });
    await this.allocate(tx, campaign, donation, now);
    await audit(tx, 'URGENT_DONATION_MOCK_PAID', donation.id, plan.userId, { billingMonth, campaignId: campaign.id });
  }

  async callback(provider: ProviderName, { providerTxId, token }: CallbackDto) {
    this.providers[provider].verify(providerTxId, token);
    return this.db.atomic(async (tx) => {
      const [payment] = await tx.$queryRaw<{ id: string }[]>`
        SELECT id FROM "Donation"
        WHERE provider = ${provider} AND "providerTxId" = ${providerTxId}
        FOR NO KEY UPDATE
      `;
      if (!payment) throw new NotFoundException('NOT_FOUND');
      const donation = await tx.donation.findUniqueOrThrow({
        where: { id: payment.id },
      });
      if (['PAID', 'PAID_UNALLOCATED', 'REFUNDED'].includes(donation.status))
        return { status: donation.status };
      // Read the campaign after taking its row lock so concurrent payments see the latest total.
      await tx.$queryRaw`
        SELECT id FROM "Campaign" WHERE id = ${donation.campaignId} FOR NO KEY UPDATE
      `;
      const campaign = await tx.campaign.findUniqueOrThrow({ where: { id: donation.campaignId } });
      const now = this.clock.now();
      if (!this.canAllocate(campaign, donation, now)) {
        await tx.donation.update({
          where: { id: donation.id },
          data: { status: 'PAID_UNALLOCATED' },
        });
        await audit(tx, 'DONATION_UNALLOCATED', donation.id, undefined, {
          campaignId: campaign.id,
          state: campaign.state,
        });
        return { status: 'PAID_UNALLOCATED' };
      }
      await this.allocate(tx, campaign, donation, now);
      return { status: 'PAID' };
    }, Prisma.TransactionIsolationLevel.ReadCommitted);
  }

  private canAllocate(campaign: Campaign, donation: Donation, now: Date) {
    return campaign.state === 'COLLECTING' &&
      campaign.deadline > now &&
      campaign.collectedTiyin < campaign.targetTiyin &&
      (donation.type !== 'ZAKAT' || campaign.zakatEligible);
  }

  private async allocate(tx: Prisma.TransactionClient, campaign: Campaign, donation: Donation, now: Date) {
    await tx.donation.update({
      where: { id: donation.id },
      data: { campaignId: campaign.id, status: 'PAID', allocatedAt: now },
    });
    const updated = await tx.campaign.update({
      where: { id: campaign.id },
      data: {
        collectedTiyin: { increment: donation.amountTiyin },
        zakatCollectedTiyin: {
          increment: donation.type === 'ZAKAT' ? donation.amountTiyin : 0n,
        },
      },
    });
    if (updated.collectedTiyin >= updated.targetTiyin)
      await this.campaigns.move(tx, updated, 'FUNDED', now);
  }

  async unallocated() {
    return jsonSafe(await this.db.donation.findMany({
      where: { status: 'PAID_UNALLOCATED' },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      take: 50,
      select: {
        id: true, amountTiyin: true, type: true, resolution: true,
        campaign: { select: { id: true, title: true } },
      },
    }));
  }

  async resolve(id: string, actor: Actor, dto: DonationResolutionDto) {
    const targetId = dto.targetCampaignId ?? null;
    if ((dto.action === 'REALLOCATE') !== (targetId !== null))
      throw new BadRequestException('INVALID_RESOLUTION');
    return this.db.atomic(async (tx) => {
      const donation = await tx.donation.findUniqueOrThrow({
        where: { id },
        include: { campaign: true, resolution: true },
      });
      const { campaign, resolution } = donation;
      if (donation.status !== 'PAID_UNALLOCATED')
        throw new ConflictException('DONATION_ALREADY_RESOLVED');
      if (actor.id === campaign.beneficiaryId || actor.id === donation.donorId)
        throw new ForbiddenException('DONATION_CONFLICT');
      const now = this.clock.now();
      let target: Campaign | null = null;
      if (targetId) {
        target = await tx.campaign.findFirstOrThrow({ where: { id: targetId, bakeryOffer: null } });
        if (target.id === campaign.id || target.fundId !== campaign.fundId ||
            !this.canAllocate(target, donation, now))
          throw new ConflictException('REALLOCATION_UNAVAILABLE');
        if (target.beneficiaryId === actor.id || target.beneficiaryId === resolution?.firstAdminId)
          throw new ForbiddenException('DONATION_CONFLICT');
      } else {
        if (donation.provider !== 'mock')
          throw new ServiceUnavailableException('REFUND_PROVIDER_UNAVAILABLE');
        devOnly();
      }
      if (!resolution || resolution.action !== dto.action || resolution.targetCampaignId !== targetId) {
        if (resolution && resolution.firstAdminId !== actor.id)
          throw new ConflictException('RESOLUTION_CHANGED');
        const proposal = { action: dto.action, targetCampaignId: targetId, firstAdminId: actor.id };
        await tx.donationResolution.upsert({
          where: { donationId: id },
          create: { ...proposal, donationId: id },
          update: proposal,
        });
        await audit(tx, 'DONATION_RESOLUTION_PROPOSED', id, actor.id, {
          action: dto.action, sourceCampaignId: campaign.id, targetCampaignId: targetId,
        });
        return { status: donation.status };
      }
      if (resolution.firstAdminId === actor.id)
        throw new ConflictException('DISTINCT_ADMINS_REQUIRED');
      await tx.donationResolution.update({
        where: { donationId: id },
        data: { secondAdminId: actor.id },
      });
      if (target) {
        await this.allocate(tx, target, donation, now);
      } else {
        await tx.donation.update({ where: { id }, data: { status: 'REFUNDED' } });
      }
      await audit(tx, 'DONATION_RESOLVED', id, actor.id, {
        action: dto.action, sourceCampaignId: campaign.id, targetCampaignId: targetId,
        firstAdminId: resolution.firstAdminId,
      });
      return { status: target ? 'PAID' : 'REFUNDED' };
    });
  }

  async checkout(providerTxId: string, token: string, lang: string) {
    this.providers.mock.verify(providerTxId, token);
    const locale: Locale =
      lang === 'uz-Cyrl' || lang === 'ru' ? lang : 'uz-Latn';
    const donation = await this.db.donation.findUniqueOrThrow({
      where: { provider_providerTxId: { provider: 'mock', providerTxId } },
    });
    const copy = mockCopy[locale];
    const form =
      donation.status !== 'PENDING'
        ? `<p>${copy.paid}</p>`
        : `<form method="post">
      <input type="hidden" name="providerTxId" value="${providerTxId}">
      <input type="hidden" name="token" value="${token}">
      <button>${copy.confirm}</button></form>`;
    return `<!doctype html><html lang="${locale}"><meta charset="utf-8"><meta name="viewport" content="width=device-width">
      <title>${copy.title}</title><main><h1>${copy.title}</h1><p>${formatMoney(donation.amountTiyin, locale)}</p>${form}</main></html>`;
  }
}

@ApiTags('donations')
@Controller('donations')
class DonationsController {
  constructor(private readonly service: DonationsService) {}

  @ApiBearerAuth()
  @Roles('ADMIN')
  @Get('unallocated')
  unallocated() {
    return this.service.unallocated();
  }

  @ApiBearerAuth()
  @Roles('ADMIN')
  @Post(':id/resolve')
  resolve(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: DonationResolutionDto,
    @CurrentActor() actor: Actor,
  ) {
    return this.service.resolve(id, actor, dto);
  }

  @Public()
  @ApiBearerAuth()
  @Post()
  create(@Body() dto: DonationDto, @CurrentActor() actor?: Actor) {
    return this.service.create(dto, actor);
  }

  @Public()
  @Post('webhook/mock')
  mock(@Body() dto: CallbackDto) {
    return this.service.callback('mock', dto);
  }

  @Public()
  @Get('mock/:id')
  @Header('Cache-Control', 'no-store')
  @Header('Referrer-Policy', 'no-referrer')
  checkout(
    @Param('id', ParseUUIDPipe) id: string,
    @Query('token') token: string,
    @Query('lang') lang = 'uz-Latn',
  ) {
    return this.service.checkout(id, token, lang);
  }

  @Public()
  @Post('mock/:id')
  @Header('Cache-Control', 'no-store')
  @Header('Referrer-Policy', 'no-referrer')
  async pay(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CallbackDto,
    @Query('lang') lang = 'uz-Latn',
  ) {
    if (id !== dto.providerTxId)
      throw new UnauthorizedException('PAYMENT_AUTH_REQUIRED');
    await this.service.callback('mock', dto);
    return this.service.checkout(id, dto.token, lang);
  }
}

@Module({
  imports: [CampaignsModule],
  providers: [DonationsService, MockPaymentProvider],
  exports: [DonationsService],
  controllers: [DonationsController],
})
export class DonationsModule {}
