import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Injectable,
  Module,
  Post,
} from '@nestjs/common';
import { ApiBearerAuth, ApiProperty, ApiTags } from '@nestjs/swagger';
import { MIN_DONATION_TIYIN } from '@ehson/shared';
import { Matches } from 'class-validator';
import { CurrentActor } from './auth';
import { Actor, audit, Clock, Database, devOnly, jsonSafe } from './core';
import { DonationsModule, DonationsService } from './donations';
import { tiyinPattern } from './dto';

const tashkentOffset = 5 * 60 * 60_000;

function dueInMonth(year: number, month: number, billingDay: number) {
  const days = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  return new Date(
    Date.UTC(year, month, Math.min(billingDay, days)) - tashkentOffset,
  );
}

class PlanDto {
  @ApiProperty() @Matches(tiyinPattern) amountTiyin!: string;
}

@Injectable()
export class DonationPlans {
  constructor(
    private readonly db: Database,
    private readonly clock: Clock,
    private readonly donations: DonationsService,
  ) {}

  async me(actor: Actor) {
    return {
      plan: jsonSafe(
        await this.db.donationPlan.findUnique({
          where: { userId: actor.id },
          select: { amountTiyin: true, active: true, nextDueAt: true },
        }),
      ),
    };
  }

  enroll(actor: Actor, dto: PlanDto) {
    devOnly();
    const amountTiyin = BigInt(dto.amountTiyin);
    if (amountTiyin < MIN_DONATION_TIYIN)
      throw new BadRequestException('DONATION_PLAN_AMOUNT_TOO_LOW');
    return this.db.atomic(async (tx) => {
      const old = await tx.donationPlan.findUnique({
        where: { userId: actor.id },
      });
      if (old?.active && old.amountTiyin === amountTiyin) return jsonSafe(old);
      const local = new Date(+this.clock.now() + tashkentOffset);
      const billingDay = local.getUTCDate();
      const nextDueAt = dueInMonth(
        local.getUTCFullYear(),
        local.getUTCMonth() + 1,
        billingDay,
      );
      const details = { amountTiyin, billingDay, nextDueAt, active: true };
      const plan = await tx.donationPlan.upsert({
        where: { userId: actor.id },
        create: { ...details, userId: actor.id },
        update: details,
      });
      await audit(tx, 'URGENT_DONATION_PLAN_SAVED', actor.id, actor.id);
      return jsonSafe(plan);
    });
  }

  cancel(actor: Actor) {
    return this.db.atomic(async (tx) => {
      const changed = await tx.donationPlan.updateMany({
        where: { userId: actor.id, active: true },
        data: { active: false },
      });
      if (changed.count)
        await audit(tx, 'URGENT_DONATION_PLAN_CANCELLED', actor.id, actor.id);
      return { active: false };
    });
  }

  async runDue() {
    if (process.env.NODE_ENV === 'production') return;
    const now = this.clock.now();
    const due = await this.db.donationPlan.findMany({
      where: { active: true, nextDueAt: { lte: now } },
      orderBy: [{ nextDueAt: 'asc' }, { userId: 'asc' }],
      take: 100,
      select: { userId: true },
    });
    let failed = false;
    for (const { userId } of due) {
      try {
        await this.payDue(userId, now);
      } catch {
        failed = true;
      }
    }
    if (failed) throw new Error('URGENT_DONATION_BATCH_INCOMPLETE');
  }

  private payDue(userId: string, now: Date) {
    return this.db.atomic(async (tx) => {
      const plan = await tx.donationPlan.findUnique({ where: { userId } });
      if (!plan?.active || plan.nextDueAt > now) return;
      const local = new Date(+now + tashkentOffset);
      const year = local.getUTCFullYear();
      const month = local.getUTCMonth();
      const due = dueInMonth(year, month, plan.billingDay);
      if (due > now) {
        await tx.donationPlan.update({
          where: { userId },
          data: { nextDueAt: due },
        });
        return;
      }

      const billingMonth = local.toISOString().slice(0, 7);
      const paid = await tx.donation.findUnique({
        where: { planId_billingMonth: { planId: userId, billingMonth } },
        select: { id: true },
      });
      if (!paid) {
        const campaign = await tx.campaign.findFirst({
          where: {
            state: 'COLLECTING',
              bakeryOffer: null,
            deadline: { gt: now },
            collectedTiyin: { lt: tx.campaign.fields.targetTiyin },
          },
          orderBy: [{ priority: 'desc' }, { deadline: 'asc' }, { id: 'asc' }],
          include: { fund: { select: { bankAccount: true } } },
        });
        if (!campaign) return;
        await this.donations.applyScheduledMockCharge(
          tx,
          campaign,
          plan,
          billingMonth,
          now,
        );
      }
      const nextDueAt = dueInMonth(year, month + 1, plan.billingDay);
      await tx.donationPlan.update({ where: { userId }, data: { nextDueAt } });
    });
  }
}

@ApiTags('donation-plans')
@ApiBearerAuth()
@Controller('donation-plans')
class DonationPlansController {
  constructor(private readonly plans: DonationPlans) {}
  @Get('me') me(@CurrentActor() actor: Actor) {
    return this.plans.me(actor);
  }
  @Post('me') enroll(@CurrentActor() actor: Actor, @Body() dto: PlanDto) {
    return this.plans.enroll(actor, dto);
  }
  @Post('cancel') cancel(@CurrentActor() actor: Actor) {
    return this.plans.cancel(actor);
  }
}

@Module({
  imports: [DonationsModule],
  controllers: [DonationPlansController],
  providers: [DonationPlans],
  exports: [DonationPlans],
})
export class DonationPlansModule {}
