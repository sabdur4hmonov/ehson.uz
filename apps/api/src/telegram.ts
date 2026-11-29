import {
  Body,
  ConflictException,
  Controller,
  Headers,
  Injectable,
  Module,
  Post,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { ApiProperty, ApiPropertyOptional, ApiTags } from '@nestjs/swagger';
import { locales, type Locale } from '@ehson/shared';
import type { Locale as DatabaseLocale } from '@prisma/client';
import {
  createHash,
  createHmac,
  randomUUID,
  timingSafeEqual,
} from 'node:crypto';
import {
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Matches,
  Max,
  Min,
} from 'class-validator';
import { Public } from './auth';
import { Clock, Database } from './core';
import { DonationsModule, DonationsService } from './donations';
import { DonationDto } from './dto';

const telegramIdPattern = /^[1-9]\d{0,15}$/;
const localeToDb = {
  'uz-Latn': 'uz_Latn',
  'uz-Cyrl': 'uz_Cyrl',
  ru: 'ru',
} satisfies Record<Locale, DatabaseLocale>;
const localeFromDb = {
  uz_Latn: 'uz-Latn',
  uz_Cyrl: 'uz-Cyrl',
  ru: 'ru',
} as const;

export function validateTelegramInitData(
  raw: string,
  token: string,
  now: Date,
): string | null {
  if (!token || !raw || raw.length > 8192) return null;
  const fields = new Map<string, string>();
  for (const [key, value] of new URLSearchParams(raw)) {
    if (!/^[a-z_]+$/.test(key) || fields.has(key) || /[\r\n]/.test(value))
      return null;
    fields.set(key, value);
  }
  const hash = fields.get('hash') ?? '';
  const date = fields.get('auth_date') ?? '';
  if (!/^[a-f0-9]{64}$/i.test(hash) || !/^\d{1,12}$/.test(date)) return null;
  const age = Math.floor(+now / 1000) - Number(date);
  if (age < -30 || age > 300) return null;
  fields.delete('hash');
  const data = [...fields.keys()]
    .sort()
    .map((key) => key + '=' + fields.get(key))
    .join('\n');
  const secret = createHmac('sha256', 'WebAppData').update(token).digest();
  const expected = createHmac('sha256', secret).update(data).digest();
  if (!timingSafeEqual(expected, Buffer.from(hash, 'hex'))) return null;
  try {
    const user: unknown = JSON.parse(fields.get('user') ?? '');
    if (
      !user ||
      typeof user !== 'object' ||
      !('id' in user) ||
      typeof user.id !== 'number' ||
      !Number.isSafeInteger(user.id) ||
      user.id <= 0
    )
      return null;
    return String(user.id);
  } catch {
    return null;
  }
}

function authorizeBot(key: string | undefined) {
  const expected = process.env.TELEGRAM_INTERNAL_SECRET;
  if (!expected || expected.length < 32)
    throw new ServiceUnavailableException('TELEGRAM_UNAVAILABLE');
  const digest = (value: string) => createHash('sha256').update(value).digest();
  if (!key || !timingSafeEqual(digest(expected), digest(key)))
    throw new UnauthorizedException('TELEGRAM_BOT_AUTH_REQUIRED');
}

class TelegramSessionDto {
  @ApiProperty() @IsString() @Length(1, 8192) initData!: string;
}
class TelegramDonationDto extends DonationDto {
  @ApiProperty() @IsString() @Length(1, 8192) initData!: string;
}
class TelegramUserDto {
  @ApiProperty() @Matches(telegramIdPattern) telegramId!: string;
}
class TelegramLanguageDto extends TelegramUserDto {
  @ApiProperty({ enum: [...locales] }) @IsIn(locales) locale!: Locale;
}
class TelegramContactDto extends TelegramUserDto {
  @ApiProperty() @Matches(/^\+998\d{9}$/) phone!: string;
}
class TelegramDeliveryDto {
  @ApiProperty() @IsUUID() id!: string;
  @ApiProperty() @IsUUID() attemptId!: string;
  @ApiProperty({ enum: ['SENT', 'REJECTED', 'UNKNOWN', 'RATE_LIMITED'] })
  @IsIn(['SENT', 'REJECTED', 'UNKNOWN', 'RATE_LIMITED'])
  outcome!: 'SENT' | 'REJECTED' | 'UNKNOWN' | 'RATE_LIMITED';
  @ApiPropertyOptional()
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(86400)
  retryAfterSec?: number;
}

@Injectable()
export class TelegramPublications {
  constructor(
    private readonly db: Database,
    private readonly clock: Clock,
  ) {}

  claim() {
    return this.db.atomic(async (tx) => {
      const now = this.clock.now();
      const recent = await tx.telegramPublication.count({
        where: { claimedAt: { gt: new Date(+now - 1200) } },
      });
      if (recent !== 0) return null;
      await tx.telegramPublication.updateMany({
        where: {
          state: 'SENDING',
          claimedAt: { lt: new Date(+now - 300_000) },
        },
        data: { state: 'UNKNOWN' },
      });
      const [next] = await tx.$queryRaw<{ id: string }[]>`
        SELECT item.id FROM "TelegramPublication" AS item
        WHERE item.state = 'READY' AND item."availableAt" <= ${now}
          AND NOT EXISTS (
            SELECT 1 FROM "TelegramPublication" AS earlier
            WHERE earlier."campaignId" = item."campaignId" AND earlier.kind = item.kind
              AND earlier.part < item.part AND earlier.state <> 'SENT'
          )
        ORDER BY item."availableAt", item."campaignId", item.part
        LIMIT 1
      `;
      if (!next) return null;
      return tx.telegramPublication.update({
        where: { id: next.id },
        data: { state: 'SENDING', claimedAt: now, attemptId: randomUUID() },
        select: { id: true, attemptId: true, campaignId: true, text: true },
      });
    });
  }

  async finish(dto: TelegramDeliveryDto) {
    const retry = dto.outcome === 'RATE_LIMITED';
    const updated = await this.db.telegramPublication.updateMany({
      where: { id: dto.id, attemptId: dto.attemptId, state: 'SENDING' },
      data: {
        state: retry ? 'READY' : dto.outcome,
        availableAt: retry
          ? new Date(+this.clock.now() + (dto.retryAfterSec ?? 5) * 1000)
          : undefined,
      },
    });
    return { recorded: updated.count === 1 };
  }
}

@ApiTags('telegram')
@Public()
@Controller('telegram')
class TelegramController {
  constructor(
    private readonly db: Database,
    private readonly clock: Clock,
    private readonly donations: DonationsService,
    private readonly publications: TelegramPublications,
  ) {}

  private validate(initData: string) {
    const token = process.env.TELEGRAM_BOT_TOKEN;
    if (!token) throw new ServiceUnavailableException('TELEGRAM_UNAVAILABLE');
    const telegramId = validateTelegramInitData(
      initData,
      token,
      this.clock.now(),
    );
    if (!telegramId)
      throw new UnauthorizedException('TELEGRAM_SESSION_INVALID');
    return telegramId;
  }

  @Post('session')
  async session(@Body() dto: TelegramSessionDto) {
    const telegramId = this.validate(dto.initData);
    const account = await this.db.telegramAccount.findUnique({
      where: { telegramId },
    });
    return {
      linked: Boolean(account?.userId),
      locale: localeFromDb[account?.locale ?? 'uz_Latn'],
    };
  }

  @Post('donations')
  async donate(@Body() { initData, ...donation }: TelegramDonationDto) {
    const telegramId = this.validate(initData);
    const account = await this.db.telegramAccount.findUnique({
      where: { telegramId },
    });
    if (!account?.userId)
      throw new UnauthorizedException('TELEGRAM_ACCOUNT_LINK_REQUIRED');
    return this.donations.create(donation, { id: account.userId, roles: [] });
  }

  @Post('bot/preferences')
  async preferences(
    @Headers('x-ehson-telegram-key') key: string | undefined,
    @Body() dto: TelegramUserDto,
  ) {
    authorizeBot(key);
    const account = await this.db.telegramAccount.findUnique({
      where: { telegramId: dto.telegramId },
    });
    return { locale: account ? localeFromDb[account.locale] : null };
  }

  @Post('bot/language')
  async setLanguage(
    @Headers('x-ehson-telegram-key') key: string | undefined,
    @Body() dto: TelegramLanguageDto,
  ) {
    authorizeBot(key);
    const locale = localeToDb[dto.locale];
    await this.db.telegramAccount.upsert({
      where: { telegramId: dto.telegramId },
      update: { locale },
      create: { telegramId: dto.telegramId, locale },
    });
    return { saved: true };
  }

  @Post('bot/contact')
  async link(
    @Headers('x-ehson-telegram-key') key: string | undefined,
    @Body() dto: TelegramContactDto,
  ) {
    authorizeBot(key);
    return this.db.atomic(async (tx) => {
      const user = await tx.user.findUnique({
        where: { phone: dto.phone },
        select: { id: true },
      });
      if (!user) return { linked: false };
      const [account, linked] = await Promise.all([
        tx.telegramAccount.findUnique({
          where: { telegramId: dto.telegramId },
        }),
        tx.telegramAccount.findUnique({ where: { userId: user.id } }),
      ]);
      if (
        (account?.userId && account.userId !== user.id) ||
        (linked && linked.telegramId !== dto.telegramId)
      )
        throw new ConflictException('TELEGRAM_ACCOUNT_ALREADY_LINKED');
      await tx.telegramAccount.upsert({
        where: { telegramId: dto.telegramId },
        update: { userId: user.id },
        create: { telegramId: dto.telegramId, userId: user.id },
      });
      return { linked: true };
    });
  }

  @Post('bot/publications/claim')
  async claim(@Headers('x-ehson-telegram-key') key: string | undefined) {
    authorizeBot(key);
    return { publication: await this.publications.claim() };
  }

  @Post('bot/publications/finish')
  async finish(
    @Headers('x-ehson-telegram-key') key: string | undefined,
    @Body() dto: TelegramDeliveryDto,
  ) {
    authorizeBot(key);
    return this.publications.finish(dto);
  }
}

@Module({
  imports: [DonationsModule],
  controllers: [TelegramController],
  providers: [TelegramPublications],
})
export class TelegramModule {}
