import { Controller, Get, Module } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { DAY_MS, MIN_DONATION_TIYIN } from '@ehson/shared';
import { Public } from './auth';
import { Clock, Database } from './core';
import { tiyinPattern } from './dto';

const isoDate = /^\d{4}-\d{2}-\d{2}$/;
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;

@ApiTags('ramadan')
@Controller('worship/ramadan')
class RamadanController {
  constructor(
    private readonly db: Database,
    private readonly clock: Clock,
  ) {}

  @Public()
  @Get()
  async configuration() {
    const startsOn = process.env.RAMADAN_START_ON ?? '';
    const days = Number(process.env.RAMADAN_DAYS);
    if (!isoDate.test(startsOn) || (days !== 29 && days !== 30))
      return { season: null };
    const utcDate = new Date(startsOn + 'T00:00:00Z');
    if (Number.isNaN(+utcDate) || !utcDate.toISOString().startsWith(startsOn))
      return { season: null };

    const campaignId = process.env.RAMADAN_FITR_CAMPAIGN_ID ?? '';
    const amountTiyin = process.env.RAMADAN_FITR_AMOUNT_TIYIN ?? '';
    const now = this.clock.now();
    const startTime = +new Date(startsOn + 'T00:00:00+05:00');
    const active = +now >= startTime && +now < startTime + days * DAY_MS;
    const validFitr =
      uuid.test(campaignId) &&
      tiyinPattern.test(amountTiyin) &&
      BigInt(amountTiyin) >= MIN_DONATION_TIYIN;
    const campaign =
      active && validFitr
        ? await this.db.campaign.findFirst({
            where: {
              id: campaignId,
              state: 'COLLECTING',
              deadline: { gt: now },
              collectedTiyin: { lt: this.db.campaign.fields.targetTiyin },
            },
            select: { id: true },
          })
        : null;
    return {
      season: {
        startsOn,
        days,
        fitr: campaign ? { campaignId: campaign.id, amountTiyin } : null,
      },
    };
  }
}

@Module({ controllers: [RamadanController] })
export class RamadanModule {}
