import {
  Body,
  ConflictException,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  Header,
  Injectable,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
} from '@nestjs/common';
import { ApiBearerAuth, ApiProperty, ApiTags } from '@nestjs/swagger';
import { IsBoolean, IsString, Length, Matches } from 'class-validator';
import { createHash, randomBytes } from 'node:crypto';
import { CurrentActor, Roles } from './auth';
import { Actor, audit, Clock, Database } from './core';
import { PointDto } from './dto';
import { requirePilotLocation, requireSosActor } from './sos-policy';
import { requireActiveVolunteer } from './volunteers';

const hash = (code: string) => createHash('sha256').update(code).digest('hex');

class InviteContactDto {
  @ApiProperty() @IsString() @Length(2, 50) alias!: string;
}
class ConfirmContactDto {
  @ApiProperty() @Matches(/^[A-Za-z0-9_-]{32}$/) code!: string;
}
class WomenEligibilityDto {
  @ApiProperty() @IsBoolean() eligible!: boolean;
}

@Injectable()
export class SosParticipants {
  constructor(
    private readonly db: Database,
    private readonly clock: Clock,
  ) {}

  contacts(actor: Actor) {
    return this.db.atomic(async (tx) => {
      await requireSosActor(tx, actor);
      const [contacts, received] = await Promise.all([
        tx.sosTrustedContact.findMany({
          where: {
            ownerId: actor.id,
            contact: { myidVerified: true, sosBan: null },
          },
          orderBy: [{ createdAt: 'asc' }, { contactId: 'asc' }],
          select: { contactId: true, alias: true },
        }),
        tx.sosTrustedContact.findMany({
          where: { contactId: actor.id },
          orderBy: [{ createdAt: 'desc' }, { ownerId: 'asc' }],
          select: { ownerId: true, owner: { select: { name: true } } },
        }),
      ]);
      return {
        contacts,
        trustedBy: received.map(({ ownerId, owner }) => ({
          ownerId,
          name: owner.name,
        })),
      };
    });
  }

  invite(actor: Actor, dto: InviteContactDto) {
    return this.db.atomic(async (tx) => {
      await requireSosActor(tx, actor);
      const now = this.clock.now();
      const [confirmed, pending] = await Promise.all([
        tx.sosTrustedContact.count({ where: { ownerId: actor.id } }),
        tx.sosContactInvite.count({
          where: { ownerId: actor.id, expiresAt: { gt: now } },
        }),
      ]);
      if (confirmed + pending >= 5)
        throw new ConflictException('SOS_CONTACT_LIMIT');
      const code = randomBytes(24).toString('base64url');
      const expiresAt = new Date(+now + 6 * 60 * 60_000);
      await tx.sosContactInvite.create({
        data: {
          codeHash: hash(code),
          ownerId: actor.id,
          expiresAt,
          alias: dto.alias,
        },
      });
      return { code, expiresAt };
    });
  }

  confirm(actor: Actor, dto: ConfirmContactDto) {
    return this.db.atomic(async (tx) => {
      await requireSosActor(tx, actor);
      const codeHash = hash(dto.code);
      const invitation = await tx.sosContactInvite.findFirstOrThrow({
        where: {
          codeHash,
          expiresAt: { gt: this.clock.now() },
          owner: { myidVerified: true, sosBan: null },
        },
      });
      if (invitation.ownerId === actor.id)
        throw new ConflictException('SOS_CONTACT_SELF');
      const enrolled = await tx.sosTrustedContact.count({
        where: { ownerId: invitation.ownerId },
      });
      if (enrolled >= 5) throw new ConflictException('SOS_CONTACT_LIMIT');
      const key = { ownerId: invitation.ownerId, contactId: actor.id };
      await tx.sosTrustedContact.upsert({
        where: { ownerId_contactId: key },
        create: { ...key, alias: invitation.alias },
        update: {},
      });
      await tx.sosContactInvite.delete({ where: { codeHash } });
      await audit(
        tx,
        'SOS_TRUSTED_CONTACT_CONFIRMED',
        invitation.ownerId,
        actor.id,
      );
      return { confirmed: true };
    });
  }

  remove(actor: Actor, id: string, received: boolean) {
    return this.db.atomic(async (tx) => {
      await requireSosActor(tx, actor);
      await tx.sosTrustedContact.deleteMany({
        where: received
          ? { contactId: actor.id, ownerId: id }
          : { ownerId: actor.id, contactId: id },
      });
      return { removed: true };
    });
  }

  async availability(actor: Actor) {
    await requireSosActor(this.db, actor);
    const [availability, volunteer] = await Promise.all([
      this.db.sosAvailability.findUnique({
        where: { volunteerId: actor.id },
        select: { availableUntil: true, womenEligible: true },
      }),
      this.db.volunteerProfile.findUnique({
        where: { userId: actor.id },
        select: { status: true },
      }),
    ]);
    return { availability, canVolunteer: volunteer?.status === 'ACTIVE' };
  }

  available(actor: Actor, point: PointDto) {
    return this.db.atomic(async (tx) => {
      await requireSosActor(tx, actor);
      await requireActiveVolunteer(tx, actor.id);
      await requirePilotLocation(tx, point.lat, point.lng);
      const availableUntil = new Date(+this.clock.now() + 60 * 60_000);
      await tx.$executeRaw`
        INSERT INTO "SosAvailability" ("volunteerId", "availableUntil", location)
        VALUES (${actor.id}, ${availableUntil}, ST_SetSRID(ST_MakePoint(${point.lng}, ${point.lat}), 4326)::geography)
        ON CONFLICT ("volunteerId") DO UPDATE SET
          "availableUntil" = EXCLUDED."availableUntil", location = EXCLUDED.location`;
      return { availableUntil };
    });
  }

  unavailable(actor: Actor) {
    return this.db.atomic(async (tx) => {
      await requireSosActor(tx, actor);
      await tx.$executeRaw`UPDATE "SosAvailability" SET location = NULL, "availableUntil" = NULL WHERE "volunteerId" = ${actor.id}`;
      return { availableUntil: null };
    });
  }

  async volunteers(actor: Actor) {
    await requireSosActor(this.db, actor);
    const rows = await this.db.volunteerProfile.findMany({
      where: { status: 'ACTIVE', user: { myidVerified: true, sosBan: null } },
      orderBy: [{ createdAt: 'desc' }, { userId: 'asc' }],
      take: 100,
      select: {
        userId: true,
        region: true,
        user: { select: { name: true } },
        sosAvailability: { select: { womenEligible: true } },
      },
    });
    return rows.map(({ userId, region, user, sosAvailability }) => ({
      id: userId,
      region,
      name: user.name,
      womenEligible: sosAvailability?.womenEligible ?? false,
      canReview: actor.id !== userId,
    }));
  }

  reviewWomenEligibility(
    actor: Actor,
    volunteerId: string,
    dto: WomenEligibilityDto,
  ) {
    return this.db.atomic(async (tx) => {
      await requireSosActor(tx, actor);
      if (actor.id === volunteerId)
        throw new ForbiddenException('SOS_INDEPENDENT_REVIEW_REQUIRED');
      await requireActiveVolunteer(tx, volunteerId);
      const updated = await tx.sosAvailability.upsert({
        where: { volunteerId },
        create: { volunteerId, womenEligible: dto.eligible },
        update: { womenEligible: dto.eligible },
        select: { womenEligible: true },
      });
      await audit(
        tx,
        'SOS_VOLUNTEER_ELIGIBILITY_REVIEWED',
        volunteerId,
        actor.id,
      );
      return updated;
    });
  }
}

@ApiTags('sos-participants')
@ApiBearerAuth()
@Controller('sos')
export class SosParticipantsController {
  constructor(private readonly service: SosParticipants) {}
  @Header('Cache-Control', 'private, no-store') @Get('contacts') contacts(
    @CurrentActor() actor: Actor,
  ) {
    return this.service.contacts(actor);
  }
  @Post('contacts/invites') invite(
    @CurrentActor() actor: Actor,
    @Body() dto: InviteContactDto,
  ) {
    return this.service.invite(actor, dto);
  }
  @Post('contacts/confirm') confirm(
    @CurrentActor() actor: Actor,
    @Body() dto: ConfirmContactDto,
  ) {
    return this.service.confirm(actor, dto);
  }

  @Delete('contacts/:id') remove(
    @CurrentActor() actor: Actor,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.service.remove(actor, id, false);
  }

  @Delete('contacts/trusted-by/:id') revoke(
    @CurrentActor() actor: Actor,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.service.remove(actor, id, true);
  }

  @Get('availability') availability(@CurrentActor() actor: Actor) {
    return this.service.availability(actor);
  }
  @Post('availability') available(
    @CurrentActor() actor: Actor,
    @Body() dto: PointDto,
  ) {
    return this.service.available(actor, dto);
  }
  @Delete('availability') unavailable(@CurrentActor() actor: Actor) {
    return this.service.unavailable(actor);
  }

  @Roles('ADMIN')
  @Header('Cache-Control', 'private, no-store')
  @Get('volunteers')
  volunteers(@CurrentActor() actor: Actor) {
    return this.service.volunteers(actor);
  }

  @Roles('ADMIN')
  @Patch('volunteers/:id/women-eligibility')
  review(
    @CurrentActor() actor: Actor,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: WomenEligibilityDto,
  ) {
    return this.service.reviewWomenEligibility(actor, id, dto);
  }
}
