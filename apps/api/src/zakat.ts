import {
  Body,
  Controller,
  Injectable,
  Module,
  Post,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { calculateZakat } from '@ehson/shared';
import { Public } from './auth';
import { Cache, devOnly, jsonSafe } from './core';
import { ZakatDto } from './dto';

interface Prices {
  goldPriceTiyinPerGram: string;
  silverPriceTiyinPerGram: string;
  source: string;
  asOf: string;
}

export abstract class MetalPriceProvider {
  abstract prices(): Promise<Prices>;
}
@Injectable()
export class MockMetalPriceProvider implements MetalPriceProvider {
  async prices(): Promise<Prices> {
    devOnly();
    return {
      goldPriceTiyinPerGram: '100000000',
      silverPriceTiyinPerGram: '1500000',
      source: 'mock',
      asOf: new Date().toISOString(),
    };
  }
}
@Injectable()
export class CentralBankMetalPriceProvider implements MetalPriceProvider {
  async prices(): Promise<never> {
    // TODO: Use approved gold/silver sources and verify their units and freshness.
    throw new ServiceUnavailableException('METAL_PRICE_UNAVAILABLE');
  }
}

@Injectable()
class ZakatService {
  constructor(
    private readonly cache: Cache,
    private readonly provider: MetalPriceProvider,
  ) {}

  async calculate(dto: ZakatDto) {
    if (process.env.NODE_ENV === 'production') {
      // Do not reuse cached development prices if the deployment environment changes.
      return this.calculateWithPrices(dto, await this.provider.prices());
    }
    const key = 'metal-prices:mock:v1';
    const cached = await this.cache.redis.get(key);
    const prices = cached
      ? (JSON.parse(cached) as Prices)
      : await this.provider.prices();
    if (!cached)
      await this.cache.redis.set(key, JSON.stringify(prices), 'EX', 86_400);
    return this.calculateWithPrices(dto, prices);
  }

  private calculateWithPrices(dto: ZakatDto, prices: Prices) {
    const result = calculateZakat({
      ...dto,
      cashTiyin: BigInt(dto.cashTiyin),
      bankTiyin: BigInt(dto.bankTiyin),
      tradeGoodsTiyin: BigInt(dto.tradeGoodsTiyin),
      receivablesTiyin: BigInt(dto.receivablesTiyin),
      debtsDueTiyin: BigInt(dto.debtsDueTiyin),
      goldPriceTiyinPerGram: BigInt(prices.goldPriceTiyinPerGram),
      silverPriceTiyinPerGram: BigInt(prices.silverPriceTiyinPerGram),
    });
    return jsonSafe({ ...result, prices });
  }
}

@ApiTags('zakat')
@Controller('zakat')
class ZakatController {
  constructor(private readonly service: ZakatService) {}
  @Public() @Post('calculate') calculate(@Body() dto: ZakatDto) {
    return this.service.calculate(dto);
  }
}

@Module({
  controllers: [ZakatController],
  providers: [
    ZakatService,
    {
      provide: MetalPriceProvider,
      useFactory: () =>
        process.env.NODE_ENV === 'production'
          ? new CentralBankMetalPriceProvider()
          : new MockMetalPriceProvider(),
    },
  ],
})
export class ZakatModule {}
