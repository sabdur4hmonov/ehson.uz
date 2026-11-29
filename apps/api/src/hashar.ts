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
  Query,
  StreamableFile,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiProperty,
  ApiPropertyOptional,
  ApiTags,
} from '@nestjs/swagger';
import { DAY_MS, locales, type Locale } from '@ehson/shared';
import type { HasharEvent, Prisma, VolunteerSkill } from '@prisma/client';
import {
  ArrayMaxSize,
  ArrayUnique,
  IsArray,
  IsIn,
  IsInt,
  IsISO8601,
  IsNumber,
  IsOptional,
  IsString,
  Length,
  Max,
  Min,
} from 'class-validator';
import { CurrentActor, Public, Roles } from './auth';
import { Actor, audit, Clock, Database } from './core';
import { PointDto } from './dto';
import { hasharCertificate } from './hashar-certificate';
import { requireActiveVolunteer, volunteerSkills } from './volunteers';

const moderation = ['PUBLISHED', 'REJECTED', 'CANCELLED'] as const;
const minuteMs = 60_000;
const checkWindow = 30 * minuteMs;
const checkRadiusMeters = 250;

class HasharCreateDto extends PointDto {
  @ApiProperty() @IsString() @Length(3, 140) title!: string;
  @ApiProperty() @IsString() @Length(5, 1000) description!: string;
  @ApiProperty() @IsString() @Length(2, 120) locationName!: string;
  @ApiProperty() @IsString() @Length(2, 120) organizerName!: string;
  @ApiProperty() @IsISO8601({ strict: true }) startsAt!: string;
  @ApiProperty() @IsISO8601({ strict: true }) endsAt!: string;
  @ApiProperty() @IsInt() @Min(1) @Max(500) slots!: number;
  @ApiProperty({ enum: volunteerSkills, isArray: true })
  @IsArray()
  @ArrayMaxSize(volunteerSkills.length)
  @ArrayUnique()
  @IsIn(volunteerSkills, { each: true })
  requiredSkills!: VolunteerSkill[];
}

class HasharModerateDto {
  @ApiProperty({ enum: moderation })
  @IsIn(moderation)
  status!: (typeof moderation)[number];
}

class HasharPositionDto extends PointDto {
  @ApiProperty() @IsNumber() @Min(0) @Max(100) accuracy!: number;
}

class CertificateQuery {
  @ApiPropertyOptional({ enum: [...locales] })
  @IsOptional()
  @IsIn(locales)
  locale?: Locale;
}

const publicEvent = {
  id: true,
  title: true,
  description: true,
  locationName: true,
  organizerName: true,
  latitude: true,
  longitude: true,
  startsAt: true,
  endsAt: true,
  slots: true,
  requiredSkills: true,
  _count: {
    select: { attendance: { where: { status: { not: 'WITHDRAWN' } } } },
  },
} satisfies Prisma.HasharEventSelect;

const ownAttendance = {
  status: true,
  checkedInAt: true,
  checkedOutAt: true,
  serviceMinutes: true,
} satisfies Prisma.HasharAttendanceSelect;

@Injectable()
class Hashars {
  constructor(
    private readonly db: Database,
    private readonly clock: Clock,
  ) {}

  feed() {
    return this.db.hasharEvent.findMany({
      where: { status: 'PUBLISHED', endsAt: { gt: this.clock.now() } },
      orderBy: [{ startsAt: 'asc' }, { id: 'asc' }],
      take: 50,
      select: publicEvent,
    });
  }

  async detail(id: string) {
    const event = await this.db.hasharEvent.findFirst({
      where: { id, status: 'PUBLISHED' },
      select: publicEvent,
    });
    if (!event) throw new NotFoundException('HASHAR_NOT_FOUND');
    return event;
  }

  async staff(actor: Actor) {
    const items = await this.db.hasharEvent.findMany({
      orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
      take: 100,
      select: { ...publicEvent, status: true, organizerId: true },
    });
    return items.map(({ organizerId, ...event }) => ({
      ...event,
      moderationAllowed: organizerId !== actor.id,
    }));
  }

  create(
    actor: Actor,
    { startsAt, endsAt, lat, lng, ...dto }: HasharCreateDto,
  ) {
    const start = new Date(startsAt);
    const end = new Date(endsAt);
    const duration = +end - +start;
    if (
      !Number.isFinite(duration) ||
      +start <= +this.clock.now() ||
      duration < 30 * minuteMs ||
      duration > DAY_MS
    )
      throw new BadRequestException('HASHAR_INVALID_TIME');
    return this.db.atomic(async (tx) => {
      if (!actor.roles.includes('ADMIN'))
        await requireActiveVolunteer(tx, actor.id);
      const event = await tx.hasharEvent.create({
        data: {
          ...dto,
          organizerId: actor.id,
          latitude: lat,
          longitude: lng,
          startsAt: start,
          endsAt: end,
        },
        select: { ...publicEvent, status: true },
      });
      await audit(tx, 'HASHAR_CREATED', event.id, actor.id);
      return event;
    });
  }

  moderate(id: string, actor: Actor, { status }: HasharModerateDto) {
    return this.db.atomic(async (tx) => {
      const event = await tx.hasharEvent.findUniqueOrThrow({ where: { id } });
      if (actor.id === event.organizerId)
        throw new ForbiddenException('INDEPENDENT_HASHAR_MODERATOR_REQUIRED');
      if (event.status === status) return { status };
      const now = this.clock.now();
      const eligible =
        event.status === 'DRAFT' &&
        status !== 'CANCELLED' &&
        +event.startsAt > +now;
      const cancellation =
        event.status === 'PUBLISHED' &&
        status === 'CANCELLED' &&
        +event.endsAt > +now;
      if (!eligible && !cancellation)
        throw new ConflictException('HASHAR_MODERATION_UNAVAILABLE');
      await tx.hasharEvent.update({ where: { id }, data: { status } });
      await audit(tx, 'HASHAR_MODERATED', id, actor.id, { status });
      return { status };
    });
  }

  participation(actor: Actor) {
    return this.db.hasharAttendance.findMany({
      where: { volunteerId: actor.id, status: { not: 'WITHDRAWN' } },
      orderBy: { event: { startsAt: 'desc' } },
      take: 100,
      select: {
        ...ownAttendance,
        event: { select: { ...publicEvent, status: true } },
      },
    });
  }

  rsvp(id: string, actor: Actor) {
    return this.db.atomic(async (tx) => {
      const key = { eventId: id, volunteerId: actor.id };
      const volunteer = await requireActiveVolunteer(tx, actor.id);
      const event = await tx.hasharEvent.findUniqueOrThrow({ where: { id } });
      if (event.status !== 'PUBLISHED')
        throw new ConflictException('HASHAR_RSVP_UNAVAILABLE');
      const booking = await tx.hasharAttendance.findUnique({
        where: { eventId_volunteerId: key },
        select: ownAttendance,
      });
      if (booking && booking.status !== 'WITHDRAWN') return booking;
      if (+event.startsAt <= +this.clock.now())
        throw new ConflictException('HASHAR_RSVP_UNAVAILABLE');
      if (
        !event.requiredSkills.every((skill) => volunteer.skills.includes(skill))
      )
        throw new ForbiddenException('HASHAR_SKILLS_REQUIRED');
      const taken = await tx.hasharAttendance.count({
        where: { eventId: id, status: { not: 'WITHDRAWN' } },
      });
      if (taken >= event.slots) throw new ConflictException('HASHAR_FULL');
      const updated = await tx.hasharAttendance.upsert({
        where: { eventId_volunteerId: key },
        create: key,
        update: { status: 'RSVP' },
        select: ownAttendance,
      });
      await audit(tx, 'HASHAR_RSVP', id, actor.id);
      return updated;
    });
  }

  withdraw(id: string, actor: Actor) {
    return this.db.atomic(async (tx) => {
      const where = {
        eventId_volunteerId: { eventId: id, volunteerId: actor.id },
      };
      const booking = await tx.hasharAttendance.findUniqueOrThrow({
        where,
        include: { event: true },
      });
      if (booking.status === 'WITHDRAWN') return { status: 'WITHDRAWN' };
      if (
        booking.status !== 'RSVP' ||
        +booking.event.startsAt <= +this.clock.now()
      )
        throw new ConflictException('HASHAR_WITHDRAW_UNAVAILABLE');
      await tx.hasharAttendance.update({
        where,
        data: { status: 'WITHDRAWN' },
      });
      await audit(tx, 'HASHAR_WITHDRAWN', id, actor.id);
      return { status: 'WITHDRAWN' };
    });
  }

  attend(id: string, actor: Actor, dto: HasharPositionDto, finish: boolean) {
    return this.db.atomic(async (tx) => {
      const where = {
        eventId_volunteerId: { eventId: id, volunteerId: actor.id },
      };
      await requireActiveVolunteer(tx, actor.id);
      const booking = await tx.hasharAttendance.findUniqueOrThrow({
        where,
        include: { event: true },
      });
      const { event, checkedInAt } = booking;
      const now = this.clock.now();
      const target = finish ? 'COMPLETED' : 'CHECKED_IN';
      if (booking.status === target)
        return tx.hasharAttendance.findUniqueOrThrow({
          where,
          select: ownAttendance,
        });
      const isOpen = finish
        ? +now <= +event.endsAt + checkWindow &&
          booking.status === 'CHECKED_IN' &&
          checkedInAt
        : +now >= +event.startsAt - checkWindow &&
          +now < +event.endsAt &&
          booking.status === 'RSVP';
      if (event.status !== 'PUBLISHED' || !isOpen)
        throw new ConflictException('HASHAR_ATTENDANCE_UNAVAILABLE');
      await this.requirePresence(tx, event, dto);

      if (!finish || !checkedInAt) {
        const updated = await tx.hasharAttendance.update({
          where,
          data: { status: 'CHECKED_IN', checkedInAt: now },
          select: ownAttendance,
        });
        await audit(tx, 'HASHAR_CHECKED_IN', id, actor.id);
        return updated;
      }

      const serviceMinutes = Math.floor(
        (Math.min(+now, +event.endsAt) -
          Math.max(+checkedInAt, +event.startsAt)) /
          minuteMs,
      );
      if (serviceMinutes < 1)
        throw new ConflictException('HASHAR_SERVICE_TIME_REQUIRED');
      const completed = await tx.hasharAttendance.update({
        where,
        data: { status: 'COMPLETED', checkedOutAt: now, serviceMinutes },
        select: ownAttendance,
      });
      await tx.volunteerProfile.update({
        where: { userId: actor.id },
        data: { serviceMinutes: { increment: serviceMinutes } },
      });
      await audit(tx, 'HASHAR_COMPLETED', id, actor.id, { serviceMinutes });
      return completed;
    });
  }

  private async requirePresence(
    tx: Prisma.TransactionClient,
    event: HasharEvent,
    point: HasharPositionDto,
  ) {
    const [result] = await tx.$queryRaw<{ nearby: boolean }[]>`
      SELECT ST_DWithin(
        ST_SetSRID(ST_MakePoint(${event.longitude}, ${event.latitude}), 4326)::geography,
        ST_SetSRID(ST_MakePoint(${point.lng}, ${point.lat}), 4326)::geography,
        ${checkRadiusMeters}
      ) AS nearby`;
    if (!result?.nearby)
      throw new ForbiddenException('HASHAR_OUTSIDE_LOCATION');
  }

  async certificate(id: string, actor: Actor, locale: Locale) {
    const item = await this.db.atomic(async (tx) => {
      const booking = await tx.hasharAttendance.findFirst({
        where: { eventId: id, volunteerId: actor.id, status: 'COMPLETED' },
        select: {
          serviceMinutes: true,
          event: {
            select: { title: true, startsAt: true, organizerName: true },
          },
          volunteer: { select: { user: { select: { name: true } } } },
        },
      });
      if (!booking?.serviceMinutes)
        throw new NotFoundException('HASHAR_CERTIFICATE_NOT_FOUND');
      await audit(tx, 'HASHAR_CERTIFICATE_VIEWED', id, actor.id);
      return {
        id,
        name: booking.volunteer.user.name,
        serviceMinutes: booking.serviceMinutes,
        ...booking.event,
      };
    });
    return new StreamableFile(await hasharCertificate(item, locale), {
      type: 'application/pdf',
      disposition: `attachment; filename="hashar-${id}.pdf"`,
    });
  }
}

@ApiTags('hashar')
@ApiBearerAuth()
@Controller('hashar')
class HasharController {
  constructor(private readonly service: Hashars) {}
  @Public() @Get() feed() {
    return this.service.feed();
  }
  @Roles('ADMIN') @Get('staff') staff(@CurrentActor() actor: Actor) {
    return this.service.staff(actor);
  }
  @Get('participation') participation(@CurrentActor() actor: Actor) {
    return this.service.participation(actor);
  }
  @Public() @Get(':id') detail(@Param('id', ParseUUIDPipe) id: string) {
    return this.service.detail(id);
  }
  @Post() create(@CurrentActor() actor: Actor, @Body() dto: HasharCreateDto) {
    return this.service.create(actor, dto);
  }

  @Roles('ADMIN')
  @Patch('staff/:id')
  moderate(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentActor() actor: Actor,
    @Body() dto: HasharModerateDto,
  ) {
    return this.service.moderate(id, actor, dto);
  }

  @Post(':id/rsvp') rsvp(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentActor() actor: Actor,
  ) {
    return this.service.rsvp(id, actor);
  }

  @Post(':id/withdraw') withdraw(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentActor() actor: Actor,
  ) {
    return this.service.withdraw(id, actor);
  }

  @Post(':id/check-in') checkIn(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentActor() actor: Actor,
    @Body() dto: HasharPositionDto,
  ) {
    return this.service.attend(id, actor, dto, false);
  }

  @Post(':id/check-out') checkOut(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentActor() actor: Actor,
    @Body() dto: HasharPositionDto,
  ) {
    return this.service.attend(id, actor, dto, true);
  }

  @Header('Cache-Control', 'private, no-store')
  @Get(':id/certificate')
  certificate(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentActor() actor: Actor,
    @Query() query: CertificateQuery,
  ) {
    return this.service.certificate(id, actor, query.locale ?? 'uz-Latn');
  }
}

@Module({ controllers: [HasharController], providers: [Hashars] })
export class HasharModule {}
