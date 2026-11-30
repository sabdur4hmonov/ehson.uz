import {
  Body,
  ConflictException,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  Module,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { CurrentActor, Public, Roles } from './auth';
import { Actor, audit, Database } from './core';
import { FeedDto, FundDto, PayeeDto } from './dto';
import { requireEligiblePayee } from './student-contract';

@ApiTags('funds')
@ApiBearerAuth()
@Roles('ADMIN')
@Controller('funds')
class FundController {
  constructor(private readonly db: Database) {}
  @Get('options')
  @Roles('BENEFICIARY', 'ADMIN')
  options() {
    return this.db.fund.findMany({
      select: { id: true, name: true },
      orderBy: { name: 'asc' },
      take: 100,
    });
  }
  @Get() list() {
    return this.db.fund.findMany({ orderBy: { name: 'asc' }, take: 100 });
  }

  @Post() create(@CurrentActor() actor: Actor, @Body() dto: FundDto) {
    return this.db.atomic(async (tx) => {
      const item = await tx.fund.create({ data: dto });
      await audit(tx, 'FUND_CREATED', item.id, actor.id);
      return item;
    });
  }

  @Put(':id') update(
    @CurrentActor() actor: Actor,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: FundDto,
  ) {
    return this.db.atomic(async (tx) => {
      if (
        await tx.campaign.count({
          where: { fundId: id, announcedAt: { not: null } },
        })
      )
        throw new ConflictException('FUND_LOCKED');
      const item = await tx.fund.update({ where: { id }, data: dto });
      await audit(tx, 'FUND_UPDATED', id, actor.id);
      return item;
    });
  }

  @Delete(':id') remove(
    @CurrentActor() actor: Actor,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.db.atomic(async (tx) => {
      await tx.fund.delete({ where: { id } });
      await audit(tx, 'FUND_DELETED', id, actor.id);
      return { id };
    });
  }
}

@ApiTags('payees')
@ApiBearerAuth()
@Roles('ADMIN')
@Controller('payees')
class PayeeController {
  constructor(private readonly db: Database) {}
  @Get() list() {
    return this.db.payee.findMany({ orderBy: { name: 'asc' }, take: 100 });
  }

  @Post() create(@CurrentActor() actor: Actor, @Body() dto: PayeeDto) {
    return this.db.atomic(async (tx) => {
      const item = await tx.payee.create({ data: dto });
      await audit(tx, 'PAYEE_CREATED', item.id, actor.id);
      return item;
    });
  }

  @Put(':id') update(
    @CurrentActor() actor: Actor,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: PayeeDto,
  ) {
    return this.db.atomic(async (tx) => {
      if (await tx.payout.count({ where: { payeeId: id } }))
        throw new ConflictException('PAYEE_LOCKED');
      if (dto.type !== 'VENDOR' && await tx.bakeryOffer.count({ where: { payeeId: id } }))
        throw new ConflictException('PAYEE_LOCKED');
      if (dto.type !== 'CLINIC' && await tx.bloodHospital.count({ where: { payeeId: id } }))
        throw new ConflictException('PAYEE_LOCKED');
      if (dto.type !== 'UNIVERSITY' && await tx.campaign.count({
        where: { payeeId: id, category: 'STUDENT_CONTRACT' },
      })) requireEligiblePayee('STUDENT_CONTRACT', dto.type);
      if (
        dto.contactUserId &&
        await tx.campaign.count({ where: { payeeId: id, beneficiaryId: dto.contactUserId } })
      )
        throw new ForbiddenException('BENEFICIARY_CONFLICT');
      const item = await tx.payee.update({ where: { id }, data: dto });
      await audit(tx, 'PAYEE_UPDATED', id, actor.id);
      return item;
    });
  }

  @Delete(':id') remove(
    @CurrentActor() actor: Actor,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.db.atomic(async (tx) => {
      if (await tx.campaign.count({ where: { payeeId: id } }))
        throw new ConflictException('PAYEE_LOCKED');
      await tx.payee.delete({ where: { id } });
      await audit(tx, 'PAYEE_DELETED', id, actor.id);
      return { id };
    });
  }
}

@ApiTags('audit')
@ApiBearerAuth()
@Roles('ADMIN')
@Controller('audit')
class AuditController {
  constructor(private readonly db: Database) {}
  @Get() list(@Query() dto: FeedDto) {
    return this.db.auditLog.findMany({
      skip: dto.offset,
      take: dto.limit,
      orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
    });
  }
}

@ApiTags('health')
@Controller()
class HealthController {
  @Public() @Get('health') health() {
    return { status: 'ok' };
  }
}

@Module({
  controllers: [
    FundController,
    PayeeController,
    AuditController,
    HealthController,
  ],
})
export class AdministrationModule {}
