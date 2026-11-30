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
import {
  ApiBearerAuth,
  ApiProperty,
  ApiPropertyOptional,
  ApiTags,
} from '@nestjs/swagger';
import { DAY_MS } from '@ehson/shared';
import type { BloodGroup, Prisma } from '@prisma/client';
import {
  Equals,
  IsBoolean,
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
import { CurrentActor, Roles } from './auth';
import { Actor, Clock, Database, audit } from './core';
import { PointDto } from './dto';

const groups = [
  'O_POS',
  'O_NEG',
  'A_POS',
  'A_NEG',
  'B_POS',
  'B_NEG',
  'AB_POS',
  'AB_NEG',
] satisfies BloodGroup[];
const repeatCooldown = 60 * DAY_MS;
const matchRadiusMeters = 25000;

class HospitalDto extends PointDto {
  @ApiProperty() @IsUUID() payeeId!: string;
  @ApiProperty() @IsString() @Length(4, 160) locationName!: string;
  @ApiProperty() @Equals(true) licenseVerified!: true;
}

class HospitalStateDto {
  @ApiProperty() @IsBoolean() active!: boolean;
}

class RequestDto {
  @ApiProperty() @IsUUID() hospitalId!: string;
  @ApiProperty({ enum: groups }) @IsIn(groups) bloodGroup!: BloodGroup;
  @ApiProperty() @IsInt() @Min(1) @Max(100) needed!: number;
  @ApiProperty() @IsInt() @Min(1) @Max(168) expiresInHours!: number;
}

class MatchDto extends PointDto {
  @ApiProperty({ enum: groups }) @IsIn(groups) bloodGroup!: BloodGroup;
  @ApiPropertyOptional()
  @IsOptional()
  @Matches(/^\d{4}-\d\d-\d\d$/)
  lastDonatedOn?: string;
}

class CompleteDonationDto {
  @ApiProperty() @Equals(true) medicalScreeningCompleted!: true;
}

type Match = {
  id: string;
  hospital: string;
  locationName: string;
  bloodGroup: BloodGroup;
  expiresAt: Date;
};

function parseReportedDate(value?: string) {
  if (!value) return null;
  const date = new Date(value + 'T00:00:00.000Z');
  if (!Number.isFinite(+date) || date.toISOString().slice(0, 10) !== value)
    throw new BadRequestException('BLOOD_DONATION_DATE_INVALID');
  // Keep the full civil day when only a date is known.
  return new Date(+date + DAY_MS - 5 * 60 * 60_000 - 1);
}

@Injectable()
class BloodDonations {
  constructor(
    private readonly db: Database,
    private readonly clock: Clock,
  ) {}

  private operatorScope(actor: Actor): Prisma.BloodHospitalWhereInput {
    if (!actor.myidVerified)
      throw new ForbiddenException('IDENTITY_UNVERIFIED');
    return { active: true, payee: { type: 'CLINIC', contactUserId: actor.id } };
  }

  async staff() {
    const [hospitals, clinics] = await Promise.all([
      this.db.bloodHospital.findMany({
        take: 100,
        orderBy: { verifiedAt: 'desc' },
        select: {
          id: true,
          active: true,
          locationName: true,
          verifiedAt: true,
          payee: { select: { name: true } },
        },
      }),
      this.db.payee.findMany({
        where: {
          type: 'CLINIC',
          bloodHospital: null,
          contactUser: { myidVerified: true },
        },
        take: 100,
        orderBy: [{ name: 'asc' }, { id: 'asc' }],
        select: { id: true, name: true },
      }),
    ]);
    return { clinics, hospitals };
  }

  verify(actor: Actor, dto: HospitalDto) {
    return this.db.atomic(async (tx) => {
      const clinic = await tx.payee.findFirstOrThrow({
        where: {
          id: dto.payeeId,
          type: 'CLINIC',
          contactUser: { myidVerified: true },
        },
        select: { contactUserId: true },
      });
      if (clinic.contactUserId === actor.id)
        throw new ForbiddenException('BLOOD_HOSPITAL_INDEPENDENT_REVIEW');
      if (dto.locationName.trim().length < 4)
        throw new BadRequestException('BLOOD_HOSPITAL_LOCATION_INVALID');
      const hospital = await tx.bloodHospital.create({
        data: {
          payeeId: dto.payeeId,
          locationName: dto.locationName.trim(),
          latitude: dto.lat,
          longitude: dto.lng,
          verifiedAt: this.clock.now(),
        },
        select: { id: true },
      });
      await audit(tx, 'BLOOD_HOSPITAL_VERIFIED', hospital.id, actor.id);
      return hospital;
    });
  }

  activation(actor: Actor, id: string, active: boolean) {
    return this.db.atomic(async (tx) => {
      const hospital = await tx.bloodHospital.findUniqueOrThrow({
        where: { id },
        select: { payee: { select: { contactUserId: true } } },
      });
      if (hospital.payee.contactUserId === actor.id)
        throw new ForbiddenException('BLOOD_HOSPITAL_INDEPENDENT_REVIEW');
      const updated = await tx.bloodHospital.update({
        where: { id },
        data: { active },
        select: { active: true },
      });
      await audit(tx, 'BLOOD_HOSPITAL_UPDATED', id, actor.id, { active });
      return updated;
    });
  }

  async operator(actor: Actor) {
    if (!actor.myidVerified) return { hospitals: [] };
    return {
      hospitals: await this.db.bloodHospital.findMany({
        where: this.operatorScope(actor),
        orderBy: [{ locationName: 'asc' }, { id: 'asc' }],
        select: {
          id: true,
          locationName: true,
          payee: { select: { name: true } },
        },
      }),
    };
  }

  create(actor: Actor, dto: RequestDto) {
    return this.db.atomic(async (tx) => {
      const hospital = await tx.bloodHospital.findFirst({
        where: { id: dto.hospitalId, ...this.operatorScope(actor) },
        select: { id: true },
      });
      if (!hospital) throw new ForbiddenException('BLOOD_HOSPITAL_UNVERIFIED');
      const now = this.clock.now();
      const request = await tx.bloodRequest.create({
        data: {
          hospitalId: hospital.id,
          bloodGroup: dto.bloodGroup,
          needed: dto.needed,
          createdAt: now,
          expiresAt: new Date(+now + dto.expiresInHours * 60 * 60_000),
        },
        select: { id: true },
      });
      await audit(tx, 'BLOOD_REQUEST_CREATED', request.id, actor.id);
      return request;
    });
  }

  requests(actor: Actor) {
    return this.db.atomic(async (tx) => {
      const hospital = this.operatorScope(actor);
      if (!(await tx.bloodHospital.count({ where: hospital })))
        throw new ForbiddenException('BLOOD_HOSPITAL_UNVERIFIED');
      const requests = await tx.bloodRequest.findMany({
        where: { hospital },
        orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
        take: 40,
        select: {
          id: true,
          bloodGroup: true,
          needed: true,
          expiresAt: true,
          closedAt: true,
          hospital: { select: { payee: { select: { name: true } } } },
          _count: { select: { responses: { where: { withdrawnAt: null } } } },
        },
      });
      await audit(tx, 'BLOOD_REQUESTS_VIEWED', actor.id, actor.id);
      return requests;
    });
  }

  close(actor: Actor, id: string) {
    return this.db.atomic(async (tx) => {
      const request = await tx.bloodRequest.findFirstOrThrow({
        where: { id, hospital: this.operatorScope(actor) },
        select: { closedAt: true },
      });
      if (!request.closedAt) {
        await tx.bloodRequest.update({
          where: { id },
          data: { closedAt: this.clock.now() },
        });
        await audit(tx, 'BLOOD_REQUEST_CLOSED', id, actor.id);
      }
      return { closed: true };
    });
  }

  private async cooldown(
    tx: Prisma.TransactionClient,
    userId: string,
    now: Date,
    reported?: Date | null,
  ) {
    if (reported && +reported > +now + DAY_MS)
      throw new BadRequestException('BLOOD_DONATION_DATE_INVALID');
    const confirmed = await tx.bloodResponse.findFirst({
      where: { donorId: userId, completedAt: { not: null } },
      orderBy: { completedAt: 'desc' },
      select: { completedAt: true },
    });
    const last = Math.max(
      confirmed?.completedAt?.getTime() ?? 0,
      reported?.getTime() ?? 0,
    );
    return last && last + repeatCooldown > +now
      ? new Date(last + repeatCooldown)
      : null;
  }

  private nearby(
    tx: Prisma.TransactionClient,
    point: MatchDto,
    now: Date,
    id?: string,
  ) {
    return tx.$queryRaw<Match[]>`
      SELECT r.id, p.name AS hospital, h."locationName", r."bloodGroup"::text AS "bloodGroup", r."expiresAt"
      FROM "BloodRequest" r JOIN "BloodHospital" h ON h.id = r."hospitalId"
      JOIN "Payee" p ON p.id = h."payeeId"
      JOIN "User" u ON u.id = p."contactUserId"
      WHERE h.active AND p.type = 'CLINIC' AND u."myidVerified"
        AND r."bloodGroup" = ${point.bloodGroup}::"BloodGroup"
        AND r."closedAt" IS NULL AND r."expiresAt" > ${now}
        AND (${id ?? null}::text IS NULL OR r.id = ${id ?? null})
        AND (SELECT count(*) FROM "BloodResponse" a WHERE a."requestId" = r.id AND a."withdrawnAt" IS NULL) < r.needed
        AND ST_DWithin(
          ST_SetSRID(ST_MakePoint(h.longitude, h.latitude), 4326)::geography,
          ST_SetSRID(ST_MakePoint(${point.lng}, ${point.lat}), 4326)::geography,
          ${matchRadiusMeters}
        )
      ORDER BY r."expiresAt", r.id LIMIT 30`;
  }

  matching(actor: Actor, dto: MatchDto) {
    return this.db.atomic(async (tx) => {
      const now = this.clock.now();
      const cooldownUntil = await this.cooldown(
        tx,
        actor.id,
        now,
        parseReportedDate(dto.lastDonatedOn),
      );
      return {
        cooldownUntil,
        requests: cooldownUntil ? [] : await this.nearby(tx, dto, now),
      };
    });
  }

  respond(actor: Actor, id: string, dto: MatchDto) {
    return this.db.atomic(async (tx) => {
      const key = { requestId: id, donorId: actor.id };
      const existing = await tx.bloodResponse.findUnique({
        where: { requestId_donorId: key },
      });
      if (existing && !existing.withdrawnAt) return { id: existing.id };
      const now = this.clock.now();
      if (
        await this.cooldown(
          tx,
          actor.id,
          now,
          parseReportedDate(dto.lastDonatedOn),
        )
      )
        throw new ConflictException('BLOOD_COOLDOWN_ACTIVE');
      if (!(await this.nearby(tx, dto, now, id)).length)
        throw new NotFoundException('BLOOD_REQUEST_NOT_AVAILABLE');
      const response = await tx.bloodResponse.upsert({
        where: { requestId_donorId: key },
        create: { ...key, createdAt: now },
        update: { createdAt: now, withdrawnAt: null },
        select: { id: true },
      });
      await audit(tx, 'BLOOD_RESPONSE_RECORDED', response.id, actor.id);
      return response;
    });
  }

  activity(actor: Actor) {
    return this.db.atomic(async (tx) => {
      const entries = await tx.bloodResponse.findMany({
        where: { donorId: actor.id, withdrawnAt: null },
        orderBy: { createdAt: 'desc' },
        take: 30,
        select: {
          id: true,
          completedAt: true,
          request: {
            select: {
              expiresAt: true,
              closedAt: true,
              hospital: {
                select: {
                  active: true,
                  locationName: true,
                  payee: { select: { name: true } },
                },
              },
            },
          },
        },
      });
      await audit(tx, 'BLOOD_ACTIVITY_VIEWED', actor.id, actor.id);
      return entries;
    });
  }

  withdraw(actor: Actor, id: string) {
    return this.db.atomic(async (tx) => {
      const changed = await tx.bloodResponse.updateMany({
        where: { id, donorId: actor.id, withdrawnAt: null, completedAt: null },
        data: { withdrawnAt: this.clock.now() },
      });
      if (!changed.count)
        throw new NotFoundException('BLOOD_RESPONSE_NOT_FOUND');
      await audit(tx, 'BLOOD_RESPONSE_WITHDRAWN', id, actor.id);
      return { withdrawn: true };
    });
  }

  complete(actor: Actor, id: string, medicalScreeningCompleted: true) {
    return this.db.atomic(async (tx) => {
      const response = await tx.bloodResponse.findFirstOrThrow({
        where: {
          id,
          withdrawnAt: null,
          request: { hospital: this.operatorScope(actor) },
        },
      });
      if (response.donorId === actor.id)
        throw new ForbiddenException('BLOOD_DONATION_INDEPENDENT_REVIEW');
      if (response.completedAt) return { completedAt: response.completedAt };
      const now = this.clock.now();
      if (await this.cooldown(tx, response.donorId, now))
        throw new ConflictException('BLOOD_COOLDOWN_ACTIVE');
      await tx.bloodResponse.update({
        where: { id },
        data: { completedAt: now },
      });
      await audit(tx, 'BLOOD_DONATION_COMPLETED', id, actor.id, {
        medicalScreeningCompleted,
      });
      return { completedAt: now };
    });
  }
}

@ApiTags('blood-donations')
@ApiBearerAuth()
@Controller('blood')
class BloodController {
  constructor(private readonly service: BloodDonations) {}

  @Roles('ADMIN') @Get('staff') staff() {
    return this.service.staff();
  }

  @Roles('ADMIN')
  @Post('staff/hospitals')
  verify(@CurrentActor() actor: Actor, @Body() dto: HospitalDto) {
    return this.service.verify(actor, dto);
  }

  @Roles('ADMIN')
  @Patch('staff/hospitals/:id')
  activation(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentActor() actor: Actor,
    @Body() dto: HospitalStateDto,
  ) {
    return this.service.activation(actor, id, dto.active);
  }

  @Get('operator') operator(@CurrentActor() actor: Actor) {
    return this.service.operator(actor);
  }

  @Header('Cache-Control', 'private, no-store')
  @Get('requests')
  requests(@CurrentActor() actor: Actor) {
    return this.service.requests(actor);
  }

  @Post('requests') create(
    @CurrentActor() actor: Actor,
    @Body() dto: RequestDto,
  ) {
    return this.service.create(actor, dto);
  }

  @Post('requests/:id/close')
  close(@Param('id', ParseUUIDPipe) id: string, @CurrentActor() actor: Actor) {
    return this.service.close(actor, id);
  }

  @Header('Cache-Control', 'private, no-store')
  @Post('matches')
  matching(@CurrentActor() actor: Actor, @Body() dto: MatchDto) {
    return this.service.matching(actor, dto);
  }

  @Post('requests/:id/respond')
  respond(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentActor() actor: Actor,
    @Body() dto: MatchDto,
  ) {
    return this.service.respond(actor, id, dto);
  }

  @Header('Cache-Control', 'private, no-store')
  @Get('activity')
  activity(@CurrentActor() actor: Actor) {
    return this.service.activity(actor);
  }

  @Post('responses/:id/withdraw')
  withdraw(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentActor() actor: Actor,
  ) {
    return this.service.withdraw(actor, id);
  }

  @Post('responses/:id/complete')
  complete(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentActor() actor: Actor,
    @Body() dto: CompleteDonationDto,
  ) {
    return this.service.complete(actor, id, dto.medicalScreeningCompleted);
  }
}

@Module({ providers: [BloodDonations], controllers: [BloodController] })
export class BloodModule {}
