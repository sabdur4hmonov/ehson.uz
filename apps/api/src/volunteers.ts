import {
  Body,
  ConflictException,
  Controller,
  ForbiddenException,
  Get,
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
import type { Prisma, VolunteerSkill } from '@prisma/client';
import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Max,
  Min,
} from 'class-validator';
import { CurrentActor, Roles } from './auth';
import {
  Actor,
  audit,
  Clock,
  Database,
  requireIndependentReviewer,
} from './core';
import { PointDto } from './dto';
import { regions } from './regions';

export const volunteerSkills = [
  'FIELD_VISIT',
  'FIRST_AID',
  'LOGISTICS',
  'EVENT_SUPPORT',
] satisfies VolunteerSkill[];
const volunteerStatuses = ['ACTIVE', 'SUSPENDED'] as const;

export async function requireActiveVolunteer(
  tx: Prisma.TransactionClient,
  userId: string,
) {
  const profile = await tx.volunteerProfile.findUnique({
    where: { userId },
    include: { user: { select: { myidVerified: true } } },
  });
  if (profile?.status !== 'ACTIVE' || !profile.user.myidVerified)
    throw new ForbiddenException('ACTIVE_VOLUNTEER_REQUIRED');
  return profile;
}

class VolunteerProfileDto {
  @ApiProperty({ enum: regions }) @IsIn(regions) region!: string;
  @ApiProperty({ enum: volunteerSkills, isArray: true })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(volunteerSkills.length)
  @ArrayUnique()
  @IsIn(volunteerSkills, { each: true })
  skills!: VolunteerSkill[];
}

class VolunteerApprovalDto {
  @ApiProperty({ enum: volunteerStatuses })
  @IsIn(volunteerStatuses)
  status!: (typeof volunteerStatuses)[number];
}

class AssignVisitDto {
  @ApiProperty() @IsUUID() campaignId!: string;
  @ApiProperty() @IsUUID() volunteerId!: string;
}

class SubmitVisitDto extends PointDto {
  @ApiProperty() @IsString() @Length(3, 500) note!: string;
  @ApiProperty() @IsInt() @Min(1) @Max(480) serviceMinutes!: number;
}

class ReviewVisitDto {
  @ApiProperty() @IsBoolean() approved!: boolean;
  @ApiPropertyOptional() @IsOptional() @IsInt() @Min(1) @Max(5) rating?: number;
}

const profileSummary = {
  userId: true,
  region: true,
  skills: true,
  status: true,
  serviceMinutes: true,
  ratingTotal: true,
  ratingCount: true,
} satisfies Prisma.VolunteerProfileSelect;

const visitSummary = {
  id: true,
  campaignId: true,
  volunteerId: true,
  status: true,
  assignedAt: true,
  submittedAt: true,
  reviewedAt: true,
  campaign: { select: { region: true, district: true } },
} satisfies Prisma.FieldVisitSelect;

@Injectable()
class Volunteers {
  constructor(
    private readonly db: Database,
    private readonly clock: Clock,
  ) {}

  async me(actor: Actor) {
    return {
      profile: await this.db.volunteerProfile.findUnique({
        where: { userId: actor.id },
        select: profileSummary,
      }),
    };
  }

  save(actor: Actor, dto: VolunteerProfileDto) {
    return this.db.atomic(async (tx) => {
      const user = await tx.user.findUniqueOrThrow({
        where: { id: actor.id },
        select: { myidVerified: true },
      });
      if (!user.myidVerified)
        throw new ForbiddenException('IDENTITY_UNVERIFIED');
      const profile = await tx.volunteerProfile.upsert({
        where: { userId: actor.id },
        create: { userId: actor.id, ...dto },
        update: dto,
        select: profileSummary,
      });
      await audit(tx, 'VOLUNTEER_PROFILE_SAVED', actor.id, actor.id);
      return profile;
    });
  }

  applicants() {
    return this.db.volunteerProfile.findMany({
      orderBy: [{ createdAt: 'desc' }, { userId: 'asc' }],
      take: 100,
      select: profileSummary,
    });
  }

  moderate(id: string, actor: Actor, dto: VolunteerApprovalDto) {
    return this.db.atomic(async (tx) => {
      const user = await tx.user.findUniqueOrThrow({
        where: { id },
        select: { myidVerified: true, roles: true },
      });
      const roles = user.roles.filter((role) => role !== 'VOLUNTEER');
      if (dto.status === 'ACTIVE') {
        if (!user.myidVerified)
          throw new ForbiddenException('IDENTITY_UNVERIFIED');
        await tx.user.update({
          where: { id },
          data: { roles: [...roles, 'VOLUNTEER'] },
        });
      } else {
        await tx.user.update({ where: { id }, data: { roles } });
      }
      const profile = await tx.volunteerProfile.update({
        where: { userId: id },
        data: dto,
        select: profileSummary,
      });
      await audit(tx, 'VOLUNTEER_PROFILE_MODERATED', id, actor.id, {
        status: dto.status,
      });
      return profile;
    });
  }

  listVisits(actor: Actor) {
    return this.db.fieldVisit.findMany({
      where: actor.roles.includes('ADMIN') ? {} : { volunteerId: actor.id },
      orderBy: [{ assignedAt: 'desc' }, { id: 'asc' }],
      take: 100,
      select: visitSummary,
    });
  }

  visit(id: string, actor: Actor) {
    return this.db.atomic(async (tx) => {
      const visit = await tx.fieldVisit.findUniqueOrThrow({
        where: { id },
        select: {
          ...visitSummary,
          note: true,
          latitude: true,
          longitude: true,
          serviceMinutes: true,
          rating: true,
        },
      });
      if (!actor.roles.includes('ADMIN') && visit.volunteerId !== actor.id)
        throw new NotFoundException('FIELD_VISIT_NOT_FOUND');
      await audit(tx, 'FIELD_VISIT_PRIVATE_REPORT_VIEWED', id, actor.id);
      return visit;
    });
  }

  assign(actor: Actor, dto: AssignVisitDto) {
    return this.db.atomic(async (tx) => {
      const campaign = await tx.campaign.findUniqueOrThrow({
        where: { id: dto.campaignId },
      });
      requireIndependentReviewer(campaign, actor.id);
      requireIndependentReviewer(campaign, dto.volunteerId);
      if (campaign.state !== 'DOCS_VERIFIED')
        throw new ConflictException('FIELD_VISIT_UNAVAILABLE');
      const volunteer = await requireActiveVolunteer(tx, dto.volunteerId);
      if (!volunteer.skills.includes('FIELD_VISIT'))
        throw new ConflictException('FIELD_VISIT_SKILL_REQUIRED');
      const pending = await tx.fieldVisit.findFirst({
        where: {
          campaignId: campaign.id,
          status: { in: ['ASSIGNED', 'SUBMITTED', 'APPROVED'] },
        },
        select: { id: true },
      });
      const verified = await tx.verificationStep.findUnique({
        where: { campaignId_step: { campaignId: campaign.id, step: 4 } },
        select: { result: true },
      });
      if (pending || verified?.result)
        throw new ConflictException('FIELD_VISIT_ALREADY_ASSIGNED');
      const visit = await tx.fieldVisit.create({
        data: dto,
        select: visitSummary,
      });
      await audit(tx, 'FIELD_VISIT_ASSIGNED', visit.id, actor.id);
      return visit;
    });
  }

  submit(id: string, actor: Actor, dto: SubmitVisitDto) {
    return this.db.atomic(async (tx) => {
      const visit = await tx.fieldVisit.findFirstOrThrow({
        where: { id, volunteerId: actor.id },
        include: { campaign: true },
      });
      requireIndependentReviewer(visit.campaign, actor.id);
      await requireActiveVolunteer(tx, actor.id);
      if (
        visit.status !== 'ASSIGNED' ||
        visit.campaign.state !== 'DOCS_VERIFIED'
      )
        throw new ConflictException('FIELD_VISIT_UNAVAILABLE');
      const report = await tx.fieldVisit.update({
        where: { id },
        select: visitSummary,
        data: {
          status: 'SUBMITTED',
          submittedAt: this.clock.now(),
          latitude: dto.lat,
          longitude: dto.lng,
          note: dto.note,
          serviceMinutes: dto.serviceMinutes,
        },
      });
      await audit(tx, 'FIELD_VISIT_SUBMITTED', id, actor.id);
      return report;
    });
  }

  review(id: string, actor: Actor, dto: ReviewVisitDto) {
    return this.db.atomic(async (tx) => {
      const visit = await tx.fieldVisit.findUniqueOrThrow({
        where: { id },
        include: { campaign: true },
      });
      requireIndependentReviewer(visit.campaign, actor.id);
      if (actor.id === visit.volunteerId)
        throw new ForbiddenException('INDEPENDENT_FIELD_REVIEW_REQUIRED');
      if (
        visit.campaign.state !== 'DOCS_VERIFIED' ||
        !['ASSIGNED', 'SUBMITTED'].includes(visit.status)
      )
        throw new ConflictException('FIELD_VISIT_UNAVAILABLE');
      const now = this.clock.now();
      if (dto.approved) {
        const { campaignId, latitude, longitude, serviceMinutes, submittedAt } =
          visit;
        if (
          visit.status !== 'SUBMITTED' ||
          latitude == null ||
          longitude == null ||
          !serviceMinutes ||
          !submittedAt
        )
          throw new ConflictException('FIELD_EVIDENCE_REQUIRED');
        const data = {
          verifierId: actor.id,
          result: true,
          note: null,
          createdAt: now,
        };
        const evidence = await tx.verificationStep.upsert({
          where: { campaignId_step: { campaignId, step: 4 } },
          create: { campaignId, step: 4, ...data },
          update: data,
        });
        await tx.$executeRaw`UPDATE "VerificationStep" SET gps = ST_SetSRID(ST_MakePoint(${longitude}, ${latitude}), 4326)::geography WHERE id = ${evidence.id}`;
        await tx.volunteerProfile.update({
          where: { userId: visit.volunteerId },
          data: {
            serviceMinutes: { increment: serviceMinutes },
            ratingTotal:
              dto.rating == null ? undefined : { increment: dto.rating },
            ratingCount: dto.rating == null ? undefined : { increment: 1 },
          },
        });
      }
      const result = await tx.fieldVisit.update({
        where: { id },
        select: visitSummary,
        data: {
          status: dto.approved ? 'APPROVED' : 'REJECTED',
          rating: dto.approved ? dto.rating : undefined,
          reviewedAt: now,
        },
      });
      await audit(tx, 'FIELD_VISIT_REVIEWED', id, actor.id, {
        approved: dto.approved,
      });
      return result;
    });
  }
}

@ApiTags('volunteers')
@ApiBearerAuth()
@Controller('volunteers')
class VolunteersController {
  constructor(private readonly service: Volunteers) {}

  @Get('me') me(@CurrentActor() actor: Actor) {
    return this.service.me(actor);
  }
  @Post('me') save(
    @CurrentActor() actor: Actor,
    @Body() dto: VolunteerProfileDto,
  ) {
    return this.service.save(actor, dto);
  }
  @Roles('ADMIN') @Get('staff') applicants() {
    return this.service.applicants();
  }

  @Roles('ADMIN')
  @Patch('staff/:id')
  moderate(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentActor() actor: Actor,
    @Body() dto: VolunteerApprovalDto,
  ) {
    return this.service.moderate(id, actor, dto);
  }

  @Get('visits') list(@CurrentActor() actor: Actor) {
    return this.service.listVisits(actor);
  }
  @Get('visits/:id') detail(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentActor() actor: Actor,
  ) {
    return this.service.visit(id, actor);
  }

  @Roles('ADMIN') @Post('visits') assign(
    @CurrentActor() actor: Actor,
    @Body() dto: AssignVisitDto,
  ) {
    return this.service.assign(actor, dto);
  }

  @Post('visits/:id/report')
  submit(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentActor() actor: Actor,
    @Body() dto: SubmitVisitDto,
  ) {
    return this.service.submit(id, actor, dto);
  }

  @Roles('ADMIN')
  @Post('visits/:id/review')
  review(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentActor() actor: Actor,
    @Body() dto: ReviewVisitDto,
  ) {
    return this.service.review(id, actor, dto);
  }
}

@Module({ controllers: [VolunteersController], providers: [Volunteers] })
export class VolunteersModule {}
