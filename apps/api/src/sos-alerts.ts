import {
  Body,
  ConflictException,
  Controller,
  ForbiddenException,
  Get,
  Header,
  Injectable,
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
  OmitType,
} from '@nestjs/swagger';
import type { Prisma, SosAbuseReason, SosAlert, SosType } from '@prisma/client';
import { IsBoolean, IsIn, IsOptional } from 'class-validator';
import { randomUUID } from 'node:crypto';
import { CurrentActor, Public, Roles } from './auth';
import { Actor, audit, Clock, Database } from './core';
import { PointDto, UploadDto } from './dto';
import {
  approximateSosLocation,
  requirePilotLocation,
  requireSosActor,
  sosPilot,
} from './sos-policy';
import { SosRealtime } from './sos-realtime';
import { Storage } from './storage';
import { requireActiveVolunteer } from './volunteers';

const requestTypes = [
  'MEDICAL',
  'STRANDED',
  'LOST',
  'DANGER',
] satisfies SosType[];
const reasons = [
  'FALSE_ALERT',
  'HARASSMENT',
  'UNSAFE_RESPONSE',
] satisfies SosAbuseReason[];
const photoTypes = ['image/jpeg', 'image/png', 'image/heic'] as const;
const maxLocationAge = 30 * 24 * 60 * 60_000;
const summaries = {
  id: true,
  type: true,
  state: true,
  createdAt: true,
  expiresAt: true,
} satisfies Prisma.SosAlertSelect;

class SosCreateDto extends PointDto {
  @ApiProperty({ enum: requestTypes }) @IsIn(requestTypes) type!: SosType;
  @ApiProperty() @IsBoolean() womenOnly!: boolean;
  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  medicalCallSelected?: boolean;
}

class SosPhotoDto extends OmitType(UploadDto, ['type', 'contentType']) {
  @ApiProperty({ enum: photoTypes })
  @IsIn(photoTypes)
  contentType!: (typeof photoTypes)[number];
}

class SosReportDto {
  @ApiProperty({ enum: reasons }) @IsIn(reasons) reason!: SosAbuseReason;
}

class ResolveAbuseDto {
  @ApiProperty() @IsBoolean() confirmed!: boolean;
}

@Injectable()
export class SosAlerts {
  constructor(
    private readonly db: Database,
    private readonly clock: Clock,
    private readonly storage: Storage,
    private readonly realtime: SosRealtime,
  ) {}

  async mine(actor: Actor) {
    await requireSosActor(this.db, actor);
    const alert = await this.db.sosAlert.findFirst({
      where: {
        requesterId: actor.id,
        state: { in: ['OPEN', 'ACCEPTED'] },
        expiresAt: { gt: this.clock.now() },
      },
      select: summaries,
      orderBy: { createdAt: 'desc' },
    });
    return { alert };
  }

  async inbox(actor: Actor) {
    await requireSosActor(this.db, actor);
    const now = this.clock.now();
    const [volunteer, eligibility] = await Promise.all([
      this.db.volunteerProfile.findUnique({
        where: { userId: actor.id },
        select: { status: true },
      }),
      this.db.sosAvailability.findUnique({
        where: { volunteerId: actor.id },
        select: { womenEligible: true },
      }),
    ]);
    return this.db.sosNotice.findMany({
      where: {
        recipientId: actor.id,
        alert: { expiresAt: { gt: now }, state: { not: 'CLOSED' } },
        OR: [
          {
            kind: 'TRUSTED',
            alert: {
              requester: { sosContacts: { some: { contactId: actor.id } } },
            },
          },
          ...(volunteer?.status === 'ACTIVE'
            ? [
                {
                  kind: 'VOLUNTEER' as const,
                  alert: {
                    ...(eligibility?.womenEligible ? {} : { womenOnly: false }),
                    OR: [
                      { state: 'OPEN' as const },
                      { acceptedById: actor.id },
                    ],
                  },
                },
              ]
            : []),
        ],
      },
      select: { kind: true, alert: { select: summaries } },
      orderBy: { createdAt: 'desc' },
      take: 50,
    });
  }

  async open(actor: Actor, dto: SosCreateDto) {
    const alert = await this.db.atomic(async (tx) => {
      await requireSosActor(tx, actor);
      if (dto.type === 'MEDICAL' && dto.medicalCallSelected !== true)
        throw new ConflictException('SOS_CALL_103_FIRST');
      await requirePilotLocation(tx, dto.lat, dto.lng);
      const now = this.clock.now();
      const recipients = await tx.sosTrustedContact.findMany({
        where: {
          ownerId: actor.id,
          contact: { myidVerified: true, sosBan: null },
        },
        select: { contactId: true },
        orderBy: { contactId: 'asc' },
        take: 5,
      });
      if (recipients.length < 3)
        throw new ConflictException('SOS_TRUSTED_CONTACTS_REQUIRED');
      await tx.sosAlert.updateMany({
        where: {
          requesterId: actor.id,
          state: { not: 'CLOSED' },
          expiresAt: { lte: now },
        },
        data: {
          state: 'CLOSED',
          latitude: null,
          longitude: null,
          photoReady: false,
          closedAt: now,
        },
      });
      if (
        await tx.sosAlert.count({
          where: { requesterId: actor.id, state: { not: 'CLOSED' } },
        })
      )
        throw new ConflictException('SOS_ALREADY_OPEN');
      const created = await tx.sosAlert.create({
        data: {
          requesterId: actor.id,
          type: dto.type,
          womenOnly: dto.womenOnly,
          latitude: dto.lat,
          longitude: dto.lng,
          createdAt: now,
          expiresAt: new Date(+now + 2 * 60 * 60_000),
          notices: {
            createMany: {
              data: recipients.map(({ contactId }) => ({
                recipientId: contactId,
                kind: 'TRUSTED',
              })),
            },
          },
        },
        select: summaries,
      });
      await audit(tx, 'SOS_OPENED', created.id, actor.id, { type: dto.type });
      return created;
    });
    await this.dispatch(alert.id).catch(() => undefined);
    return alert;
  }

  private async dispatch(id: string) {
    const now = this.clock.now();
    const draft = await this.db.sosAlert.findFirst({
      where: { id, state: 'OPEN', expiresAt: { gt: now } },
    });
    if (!draft) return;
    if (!draft.trustedDispatchedAt) {
      const trusted = await this.db.sosNotice.findMany({
        where: {
          alertId: id,
          kind: 'TRUSTED',
          recipient: {
            sosBan: null,
            myidVerified: true,
            sosTrustedBy: { some: { ownerId: draft.requesterId } },
          },
        },
        select: { recipientId: true },
        orderBy: { recipientId: 'asc' },
      });
      await this.realtime.notify(
        id,
        trusted.map((notice) => notice.recipientId),
        true,
      );
      await this.db.sosAlert.updateMany({
        where: { id, state: 'OPEN', trustedDispatchedAt: null },
        data: { trustedDispatchedAt: now },
      });
    }
    if (draft.type === 'DANGER' || draft.volunteersDispatchedAt) return;
    const recipients = await this.db.atomic(async (tx) => {
      const alert = await tx.sosAlert.findFirst({
        where: {
          id,
          state: 'OPEN',
          trustedDispatchedAt: { not: null },
          volunteersDispatchedAt: null,
          expiresAt: { gt: now },
        },
      });
      if (
        !alert ||
        alert.latitude == null ||
        alert.longitude == null ||
        alert.type === 'DANGER'
      )
        return [];
      const point = { lat: alert.latitude, lng: alert.longitude };
      const candidates = await tx.$queryRaw<{ id: string }[]>`
        SELECT a."volunteerId" AS id FROM "SosAvailability" a
        JOIN "VolunteerProfile" v ON v."userId" = a."volunteerId"
        JOIN "User" u ON u.id = v."userId"
        LEFT JOIN "SosBan" b ON b."userId" = u.id
        WHERE a."availableUntil" > ${now} AND v.status = 'ACTIVE' AND u."myidVerified" AND b."userId" IS NULL
          AND a."volunteerId" <> ${alert.requesterId} AND (NOT ${alert.womenOnly} OR a."womenEligible")
          AND (${alert.type} <> 'MEDICAL' OR 'FIRST_AID'::"VolunteerSkill" = ANY(v.skills))
          AND NOT EXISTS (SELECT 1 FROM "SosNotice" n WHERE n."alertId" = ${id} AND n."recipientId" = u.id AND n.kind = 'TRUSTED')
          AND ST_DWithin(a.location, ST_SetSRID(ST_MakePoint(${point.lng}, ${point.lat}), 4326)::geography, 3000)
        ORDER BY ST_Distance(a.location, ST_SetSRID(ST_MakePoint(${point.lng}, ${point.lat}), 4326)::geography), u.id
        LIMIT 20`;
      if (!candidates.length) return [];
      await tx.sosNotice.createMany({
        data: candidates.map(({ id: recipientId }) => ({
          alertId: id,
          recipientId,
          kind: 'VOLUNTEER',
        })),
        skipDuplicates: true,
      });
      await tx.sosAlert.update({
        where: { id },
        data: { volunteersDispatchedAt: now },
      });
      return candidates.map((candidate) => candidate.id);
    });
    await this.realtime.notify(id, recipients, true);
  }

  private async participant(
    tx: Prisma.TransactionClient,
    alert: SosAlert,
    actor: Actor,
    activeOnly = true,
  ) {
    if (
      activeOnly &&
      (alert.state === 'CLOSED' || alert.expiresAt <= this.clock.now())
    )
      throw new NotFoundException('SOS_ALERT_NOT_FOUND');
    if (alert.requesterId === actor.id) return 'requester';
    const contact = await tx.sosTrustedContact.findUnique({
      where: {
        ownerId_contactId: { ownerId: alert.requesterId, contactId: actor.id },
      },
    });
    const notices = await tx.sosNotice.findMany({
      where: { alertId: alert.id, recipientId: actor.id },
      select: { kind: true },
    });
    if (contact && notices.some(({ kind }) => kind === 'TRUSTED'))
      return 'trusted';
    if (!activeOnly && alert.acceptedById === actor.id) return 'accepted';
    if (
      alert.type !== 'DANGER' &&
      notices.some(({ kind }) => kind === 'VOLUNTEER') &&
      (alert.state === 'OPEN' || alert.acceptedById === actor.id)
    ) {
      await requireActiveVolunteer(tx, actor.id);
      const allowed = await tx.sosAvailability.findUnique({
        where: { volunteerId: actor.id },
        select: { womenEligible: true },
      });
      if (alert.womenOnly && !allowed?.womenEligible)
        throw new ForbiddenException('SOS_VOLUNTEER_NOT_ELIGIBLE');
      return alert.acceptedById === actor.id ? 'accepted' : 'offer';
    }
    throw new NotFoundException('SOS_ALERT_NOT_FOUND');
  }

  detail(id: string, actor: Actor) {
    return this.db.atomic(async (tx) => {
      await requireSosActor(tx, actor);
      const alert = await tx.sosAlert.findUniqueOrThrow({ where: { id } });
      const role = await this.participant(tx, alert, actor);
      const { latitude, longitude } = alert;
      const exact = role === 'requester' || role === 'accepted';
      const location =
        latitude == null || longitude == null
          ? null
          : exact
            ? { lat: latitude, lng: longitude, accuracyMeters: null }
            : approximateSosLocation(latitude, longitude);
      if (exact && location)
        await audit(tx, 'SOS_EXACT_LOCATION_VIEWED', alert.id, actor.id);
      return {
        id,
        type: alert.type,
        state: alert.state,
        expiresAt: alert.expiresAt,
        role,
        location,
        photoAvailable: role === 'accepted' && alert.photoReady,
        canReport: role !== 'requester' || alert.acceptedById !== null,
      };
    });
  }

  async accept(id: string, actor: Actor) {
    const recipientIds = await this.db.atomic(async (tx) => {
      await requireSosActor(tx, actor);
      const alert = await tx.sosAlert.findUniqueOrThrow({ where: { id } });
      const role = await this.participant(tx, alert, actor);
      if (role === 'accepted') return [];
      if (role !== 'offer' || alert.state !== 'OPEN')
        throw new ForbiddenException('SOS_ACCEPT_FORBIDDEN');
      const availability = await tx.sosAvailability.findUnique({
        where: { volunteerId: actor.id },
      });
      if (
        !availability?.availableUntil ||
        availability.availableUntil <= this.clock.now()
      )
        throw new ConflictException('SOS_VOLUNTEER_UNAVAILABLE');
      const now = this.clock.now();
      await tx.sosAlert.updateMany({
        where: {
          acceptedById: actor.id,
          state: 'ACCEPTED',
          expiresAt: { lte: now },
        },
        data: {
          state: 'CLOSED',
          latitude: null,
          longitude: null,
          photoReady: false,
          closedAt: now,
        },
      });
      if (
        await tx.sosAlert.count({
          where: { acceptedById: actor.id, state: 'ACCEPTED' },
        })
      )
        throw new ConflictException('SOS_VOLUNTEER_BUSY');
      await tx.sosAlert.update({
        where: { id },
        data: { state: 'ACCEPTED', acceptedById: actor.id },
      });
      await audit(tx, 'SOS_ACCEPTED', alert.id, actor.id);
      return this.audience(tx, alert);
    });
    await this.realtime.notify(id, recipientIds);
    return { state: 'ACCEPTED' };
  }

  private async audience(tx: Prisma.TransactionClient, alert: SosAlert) {
    const notices = await tx.sosNotice.findMany({
      where: {
        alertId: alert.id,
        recipient: { myidVerified: true, sosBan: null },
        OR: [
          { kind: 'VOLUNTEER' },
          {
            kind: 'TRUSTED',
            recipient: {
              sosTrustedBy: { some: { ownerId: alert.requesterId } },
            },
          },
        ],
      },
      distinct: ['recipientId'],
      select: { recipientId: true },
    });
    return [
      alert.requesterId,
      ...notices.map(({ recipientId }) => recipientId),
    ];
  }

  async close(id: string, actor: Actor) {
    const result = await this.db.atomic(async (tx) => {
      await requireSosActor(tx, actor);
      const alert = await tx.sosAlert.findUniqueOrThrow({ where: { id } });
      if (actor.id !== alert.requesterId && actor.id !== alert.acceptedById)
        throw new NotFoundException('SOS_ALERT_NOT_FOUND');
      if (alert.state !== 'CLOSED') {
        await tx.sosAlert.update({
          where: { id },
          data: {
            state: 'CLOSED',
            latitude: null,
            longitude: null,
            closedAt: this.clock.now(),
            photoReady: false,
          },
        });
        await audit(tx, 'SOS_CLOSED', id, actor.id);
      }
      return { alert, audience: await this.audience(tx, alert) };
    });
    await this.removePhoto(result.alert).catch(() => undefined);
    await this.realtime.notify(id, result.audience);
    return { state: 'CLOSED' };
  }

  photoUpload(id: string, actor: Actor, dto: SosPhotoDto) {
    return this.db.atomic(async (tx) => {
      await requireSosActor(tx, actor);
      const alert = await tx.sosAlert.findFirstOrThrow({
        where: {
          id,
          requesterId: actor.id,
          type: { not: 'DANGER' },
          state: { not: 'CLOSED' },
          expiresAt: { gt: this.clock.now() },
        },
      });
      if (alert.photoReady)
        throw new ConflictException('SOS_PHOTO_ALREADY_ATTACHED');
      const key = alert.photoKey ?? 'sos-private/' + id + '/' + randomUUID();
      const target = await this.storage.put(
        key,
        dto.contentType,
        dto.contentLength,
      );
      await tx.sosAlert.update({
        where: { id },
        data: {
          photoKey: key,
          photoUploadExpiresAt: new Date(
            +this.clock.now() + target.expiresIn * 1000,
          ),
        },
      });
      return target;
    });
  }

  async confirmPhoto(id: string, actor: Actor) {
    const acceptedById = await this.db.atomic(async (tx) => {
      await requireSosActor(tx, actor);
      const alert = await tx.sosAlert.findFirstOrThrow({
        where: {
          id,
          requesterId: actor.id,
          state: { not: 'CLOSED' },
          expiresAt: { gt: this.clock.now() },
        },
      });
      if (!alert.photoKey) throw new ConflictException('SOS_PHOTO_MISSING');
      await this.storage.check(alert.photoKey);
      await tx.sosAlert.update({ where: { id }, data: { photoReady: true } });
      await audit(tx, 'SOS_PHOTO_ATTACHED', id, actor.id);
      return alert.acceptedById;
    });
    if (acceptedById) await this.realtime.notify(id, [acceptedById]);
    return { ready: true };
  }

  photo(id: string, actor: Actor) {
    return this.db.atomic(async (tx) => {
      await requireSosActor(tx, actor);
      const alert = await tx.sosAlert.findUniqueOrThrow({ where: { id } });
      if (
        (await this.participant(tx, alert, actor)) !== 'accepted' ||
        !alert.photoReady ||
        !alert.photoKey
      )
        throw new NotFoundException('SOS_PHOTO_NOT_FOUND');
      const url = await this.storage.get(alert.photoKey);
      await audit(tx, 'SOS_PHOTO_VIEWED', id, actor.id);
      return { url, expiresIn: 300 };
    });
  }

  report(id: string, actor: Actor, dto: SosReportDto) {
    return this.db.atomic(async (tx) => {
      await requireSosActor(tx, actor);
      const alert = await tx.sosAlert.findUniqueOrThrow({ where: { id } });
      const role = await this.participant(tx, alert, actor, false);
      const target =
        role === 'requester' ? alert.acceptedById : alert.requesterId;
      if (!target) throw new ForbiddenException('SOS_REPORT_FORBIDDEN');
      const key = { alertId: id, reporterId: actor.id, targetId: target };
      const report = await tx.sosAbuseReport.upsert({
        where: { alertId_reporterId_targetId: key },
        create: { ...key, reason: dto.reason },
        update: {},
        select: { id: true },
      });
      await audit(tx, 'SOS_ABUSE_REPORTED', report.id, actor.id);
      return report;
    });
  }

  async unresolved(actor: Actor) {
    await requireSosActor(this.db, actor);
    const queue = await this.db.sosAbuseReport.findMany({
      where: { resolvedAt: null },
      orderBy: { createdAt: 'asc' },
      select: {
        id: true,
        reporterId: true,
        targetId: true,
        reason: true,
        createdAt: true,
        alert: { select: { id: true, type: true, state: true } },
      },
      take: 100,
    });
    return queue.map(({ reporterId, targetId, ...report }) => ({
      ...report,
      targetId,
      canResolve: ![reporterId, targetId].includes(actor.id),
    }));
  }

  async resolve(id: string, actor: Actor, dto: ResolveAbuseDto) {
    const closed = await this.db.atomic(async (tx) => {
      await requireSosActor(tx, actor);
      const report = await tx.sosAbuseReport.findUniqueOrThrow({
        where: { id },
      });
      if ([report.reporterId, report.targetId].includes(actor.id))
        throw new ForbiddenException('SOS_INDEPENDENT_REVIEW_REQUIRED');
      if (report.resolvedAt) throw new ConflictException('SOS_REPORT_RESOLVED');
      const now = this.clock.now();
      await tx.sosAbuseReport.update({
        where: { id },
        data: { resolvedAt: now, confirmed: dto.confirmed },
      });
      await audit(tx, 'SOS_ABUSE_RESOLVED', id, actor.id, {
        confirmed: dto.confirmed,
      });
      if (!dto.confirmed) return [];
      await tx.sosBan.upsert({
        where: { userId: report.targetId },
        create: { userId: report.targetId, reportId: id },
        update: {},
      });
      await tx.$executeRaw`UPDATE "SosAvailability" SET location = NULL, "availableUntil" = NULL WHERE "volunteerId" = ${report.targetId}`;
      const alerts = await tx.sosAlert.findMany({
        where: {
          state: { not: 'CLOSED' },
          OR: [
            { requesterId: report.targetId },
            { acceptedById: report.targetId },
          ],
        },
      });
      await tx.sosAlert.updateMany({
        where: { id: { in: alerts.map((alert) => alert.id) } },
        data: {
          state: 'CLOSED',
          latitude: null,
          longitude: null,
          photoReady: false,
          closedAt: now,
        },
      });
      return Promise.all(
        alerts.map(async (alert) => ({
          alert,
          audience: await this.audience(tx, alert),
        })),
      );
    });
    for (const item of closed) {
      await this.removePhoto(item.alert).catch(() => undefined);
      await this.realtime.notify(item.alert.id, item.audience);
    }
    return { confirmed: dto.confirmed };
  }

  private async removePhoto(
    alert: Pick<SosAlert, 'id' | 'photoKey' | 'photoUploadExpiresAt'>,
  ) {
    if (!alert.photoKey) return;
    await this.storage.delete(alert.photoKey);
    if (
      !alert.photoUploadExpiresAt ||
      alert.photoUploadExpiresAt <= this.clock.now()
    )
      await this.db.sosAlert.updateMany({
        where: { id: alert.id, photoKey: alert.photoKey, state: 'CLOSED' },
        data: { photoKey: null, photoReady: false, photoUploadExpiresAt: null },
      });
  }

  async maintain() {
    const now = this.clock.now();
    const cutoff = new Date(+now - maxLocationAge);
    await this.db.sosAlert.updateMany({
      where: {
        state: { not: 'CLOSED' },
        OR: [{ expiresAt: { lte: now } }, { createdAt: { lte: cutoff } }],
      },
      data: {
        state: 'CLOSED',
        latitude: null,
        longitude: null,
        photoReady: false,
        closedAt: now,
      },
    });
    await this.db
      .$executeRaw`UPDATE "SosAvailability" SET location = NULL, "availableUntil" = NULL WHERE "availableUntil" <= ${now}`;
    await this.db.sosContactInvite.deleteMany({
      where: { expiresAt: { lte: now } },
    });
    const photos = await this.db.sosAlert.findMany({
      where: {
        state: 'CLOSED',
        photoKey: { not: null },
        OR: [
          { closedAt: now },
          { photoUploadExpiresAt: null },
          { photoUploadExpiresAt: { lte: now } },
        ],
      },
      select: { id: true, photoKey: true, photoUploadExpiresAt: true },
      orderBy: { closedAt: 'asc' },
      take: 50,
    });
    await Promise.allSettled(photos.map((alert) => this.removePhoto(alert)));
    if (!sosPilot()) return;
    const awaiting = await this.db.sosAlert.findMany({
      where: {
        state: 'OPEN',
        expiresAt: { gt: now },
        OR: [
          { trustedDispatchedAt: null },
          { type: { not: 'DANGER' }, volunteersDispatchedAt: null },
        ],
      },
      select: { id: true },
      take: 100,
    });
    await Promise.allSettled(awaiting.map(({ id }) => this.dispatch(id)));
  }
}

@ApiTags('sos')
@ApiBearerAuth()
@Controller('sos')
export class SosAlertsController {
  constructor(
    private readonly service: SosAlerts,
    private readonly realtime: SosRealtime,
  ) {}
  @Public() @Get('config') config() {
    return { enabled: Boolean(sosPilot()) };
  }
  @Header('Cache-Control', 'private, no-store') @Get('mine') mine(
    @CurrentActor() actor: Actor,
  ) {
    return this.service.mine(actor);
  }
  @Header('Cache-Control', 'private, no-store') @Get('inbox') inbox(
    @CurrentActor() actor: Actor,
  ) {
    return this.service.inbox(actor);
  }
  @Header('Cache-Control', 'no-store') @Post('realtime-ticket') ticket(
    @CurrentActor() actor: Actor,
  ) {
    return this.realtime.ticket(actor);
  }
  @Post('alerts') open(
    @CurrentActor() actor: Actor,
    @Body() dto: SosCreateDto,
  ) {
    return this.service.open(actor, dto);
  }

  @Header('Cache-Control', 'private, no-store')
  @Get('alerts/:id')
  detail(@CurrentActor() actor: Actor, @Param('id', ParseUUIDPipe) id: string) {
    return this.service.detail(id, actor);
  }
  @Post('alerts/:id/accept') accept(
    @CurrentActor() actor: Actor,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.service.accept(id, actor);
  }
  @Post('alerts/:id/close') close(
    @CurrentActor() actor: Actor,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.service.close(id, actor);
  }
  @Post('alerts/:id/photo') upload(
    @CurrentActor() actor: Actor,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: SosPhotoDto,
  ) {
    return this.service.photoUpload(id, actor, dto);
  }
  @Post('alerts/:id/photo/confirm') confirm(
    @CurrentActor() actor: Actor,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.service.confirmPhoto(id, actor);
  }
  @Header('Cache-Control', 'private, no-store')
  @Get('alerts/:id/photo')
  photo(@CurrentActor() actor: Actor, @Param('id', ParseUUIDPipe) id: string) {
    return this.service.photo(id, actor);
  }
  @Post('alerts/:id/abuse') report(
    @CurrentActor() actor: Actor,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: SosReportDto,
  ) {
    return this.service.report(id, actor, dto);
  }
  @Header('Cache-Control', 'private, no-store')
  @Roles('ADMIN')
  @Get('abuse')
  unresolved(@CurrentActor() actor: Actor) {
    return this.service.unresolved(actor);
  }
  @Roles('ADMIN') @Patch('abuse/:id') resolve(
    @CurrentActor() actor: Actor,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ResolveAbuseDto,
  ) {
    return this.service.resolve(id, actor, dto);
  }
}
