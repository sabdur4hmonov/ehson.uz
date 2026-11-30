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
  Post,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { Prisma } from '@prisma/client';
import { CurrentActor, Roles } from './auth';
import {
  Actor,
  audit,
  Database,
  jsonSafe,
  requireIndependentReviewer,
} from './core';
import { PayoutDto } from './dto';
import { requireEligiblePayee } from './student-contract';

@Injectable()
export class PayoutService {
  constructor(private readonly db: Database) {}

  async list() {
    return jsonSafe(
      await this.db.payout.findMany({
        take: 50,
        orderBy: { createdAt: 'desc' },
        include: {
          campaign: { select: { title: true } },
          payee: { select: { name: true, type: true } },
        },
      }),
    );
  }

  async create(actor: Actor, dto: PayoutDto) {
    return this.db.atomic(async (tx) =>
      jsonSafe(
        await this.reserve(
          tx,
          actor,
          dto.campaignId,
          BigInt(dto.amountTiyin),
          BigInt(dto.zakatTiyin ?? '0'),
        ),
      ),
    );
  }

  async reserve(
    tx: Prisma.TransactionClient,
    actor: Actor,
    campaignId: string,
    amountTiyin: bigint,
    zakatTiyin: bigint,
    bakeryOfferId?: string,
  ) {
    if (amountTiyin <= 0n || zakatTiyin > amountTiyin)
      throw new BadRequestException('INVALID_PAYOUT');
    const campaign = await tx.campaign.findUniqueOrThrow({
      where: { id: campaignId },
      include: {
        payee: { select: { type: true } },
        bakeryOffer: { select: { id: true, payeeId: true } },
      },
    });
    if (!['CLOSED', 'REPORTED'].includes(campaign.state) || !campaign.payeeId)
      throw new ConflictException('PAYOUT_UNAVAILABLE');
    if (
      campaign.bakeryOffer?.id !== bakeryOfferId ||
      (campaign.bakeryOffer &&
        (campaign.bakeryOffer.payeeId !== campaign.payeeId ||
          campaign.payee?.type !== 'VENDOR' ||
          zakatTiyin !== 0n))
    )
      throw new ConflictException('BAKERY_SETTLEMENT_REQUIRED');
    requireEligiblePayee(campaign.category, campaign.payee?.type);
    const { _sum } = await tx.payout.aggregate({
      where: { campaignId: campaign.id },
      _sum: { amountTiyin: true, zakatTiyin: true },
    });
    const reserved = _sum.amountTiyin ?? 0n;
    const reservedZakat = _sum.zakatTiyin ?? 0n;
    if (
      reservedZakat + zakatTiyin > campaign.zakatCollectedTiyin ||
      reserved - reservedZakat + amountTiyin - zakatTiyin >
        campaign.collectedTiyin - campaign.zakatCollectedTiyin
    ) {
      throw new ConflictException('INSUFFICIENT_PAYOUT_BALANCE');
    }
    const payout = await tx.payout.create({
      data: {
        amountTiyin,
        zakatTiyin,
        campaignId: campaign.id,
        payeeId: campaign.payeeId,
      },
    });
    await audit(tx, 'PAYOUT_CREATED', payout.id, actor.id);
    return payout;
  }

  async approve(actor: Actor, id: string) {
    return this.db.atomic(async (tx) => {
      const payout = await tx.payout.findUniqueOrThrow({
        where: { id },
        include: { campaign: { select: { beneficiaryId: true } } },
      });
      requireIndependentReviewer(payout.campaign, actor.id);
      if (payout.status !== 'PENDING')
        throw new ConflictException('PAYOUT_NOT_PENDING');
      if (payout.firstAdminId === actor.id)
        throw new ConflictException('DISTINCT_ADMINS_REQUIRED');
      const data = payout.firstAdminId
        ? { secondAdminId: actor.id, status: 'APPROVED' as const }
        : { firstAdminId: actor.id };
      const updated = await tx.payout.update({ where: { id }, data });
      await audit(tx, 'PAYOUT_APPROVED', id, actor.id);
      return jsonSafe(updated);
    });
  }

  async sent(actor: Actor, id: string) {
    return this.db.atomic(async (tx) => {
      const payout = await tx.payout.findUniqueOrThrow({
        where: { id },
        include: {
          campaign: { select: { category: true } },
          payee: { select: { type: true } },
        },
      });
      requireEligiblePayee(payout.campaign.category, payout.payee.type);
      if (
        payout.status !== 'APPROVED' ||
        !payout.firstAdminId ||
        !payout.secondAdminId ||
        payout.firstAdminId === payout.secondAdminId
      ) {
        throw new ConflictException('PAYOUT_NOT_APPROVED');
      }
      const updated = await tx.payout.update({
        where: { id },
        data: { status: 'SENT', sentAt: new Date() },
      });
      await audit(tx, 'PAYOUT_SENT', id, actor.id);
      return jsonSafe(updated);
    });
  }
}

@ApiBearerAuth()
@ApiTags('payouts')
@Roles('ADMIN')
@Controller('payouts')
class PayoutController {
  constructor(private readonly service: PayoutService) {}

  @Get() list() {
    return this.service.list();
  }
  @Post() create(@CurrentActor() actor: Actor, @Body() dto: PayoutDto) {
    return this.service.create(actor, dto);
  }
  @Post(':id/approve') approve(
    @CurrentActor() actor: Actor,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.service.approve(actor, id);
  }
  @Post(':id/sent') sent(
    @CurrentActor() actor: Actor,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.service.sent(actor, id);
  }
}

@Module({
  providers: [PayoutService],
  controllers: [PayoutController],
  exports: [PayoutService],
})
export class PayoutsModule {}
