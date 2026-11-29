import { Controller, Get, Module } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Public } from './auth';
import { Database, jsonSafe } from './core';

@ApiTags('transparency')
@Controller('transparency')
class TransparencyController {
  constructor(private readonly db: Database) {}

  @Public()
  @Get()
  async totals() {
    const [donations, payouts, campaigns] = await this.db.$transaction([
      this.db.campaign.aggregate({
        _sum: { collectedTiyin: true, zakatCollectedTiyin: true },
      }),
      this.db.payout.aggregate({
        where: { status: 'SENT' },
        _sum: { amountTiyin: true, zakatTiyin: true },
      }),
      this.db.campaign.findMany({
        where: { payouts: { some: { status: 'SENT' } } },
        select: { beneficiaryId: true },
      }),
    ]);
    return jsonSafe({
      collectedTiyin: donations._sum.collectedTiyin ?? 0n,
      zakatTiyin: donations._sum.zakatCollectedTiyin ?? 0n,
      paidOutTiyin: payouts._sum.amountTiyin ?? 0n,
      zakatPaidOutTiyin: payouts._sum.zakatTiyin ?? 0n,
      campaignsHelped: campaigns.length,
      beneficiariesCount: new Set(campaigns.map((row) => row.beneficiaryId))
        .size,
    });
  }
}

@Module({ controllers: [TransparencyController] })
export class TransparencyModule {}
