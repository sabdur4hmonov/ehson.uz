import {
  BadRequestException, Body, ConflictException, Controller,
  Get, Injectable, Module, NotFoundException, Param, ParseUUIDPipe, Patch, Post,
} from '@nestjs/common';
import { ApiBearerAuth, ApiProperty, ApiPropertyOptional, ApiTags, OmitType } from '@nestjs/swagger';
import { commissionStatus, registryStatuses, type RegistryStatus } from '@ehson/shared';
import type { OrphanAgeRange, OrphanDocumentKind, OrphanNeed } from '@prisma/client';
import { ArrayMaxSize, ArrayMinSize, ArrayUnique, IsArray, IsBoolean, IsIn, IsInt, IsOptional, IsUUID, Matches, Max, Min } from 'class-validator';
import { randomUUID } from 'node:crypto';
import { CurrentActor, Public, Roles } from './auth';
import { Actor, audit, Clock, Database } from './core';
import { UploadDto } from './dto';
import { orphanNeeds, orphanPublicFields, requireFundStaff, requireStaffProfile } from './orphan-policy';
import { Storage } from './storage';
import { SponsorshipsController, Sponsorships, RecurringPaymentProvider, MockRecurringPaymentProvider } from './sponsorships';

const ageRanges = ['AGE_0_5', 'AGE_6_12', 'AGE_13_17'] satisfies OrphanAgeRange[];
const regions = [
  'KARAKALPAKSTAN', 'ANDIJON', 'BUXORO', 'FARGONA', 'JIZZAX', 'NAMANGAN',
  'NAVOIY', 'QASHQADARYO', 'SAMARQAND', 'SIRDARYO', 'SURXONDARYO',
  'TOSHKENT', 'TOSHKENT_SHAHRI', 'XORAZM',
];

class AssignFundStaffDto {
  @ApiProperty() @IsUUID() fundId!: string;
  @ApiProperty() @IsUUID() userId!: string;
  @ApiProperty() @IsBoolean() assigned!: boolean;
}

class OrphanCreateDto {
  @ApiProperty() @IsUUID() fundId!: string;
  @ApiProperty() @Matches(/^\p{L}[\p{L}\p{M}’‘ʼʻ'-]{0,39}$/u) firstName!: string;
  @ApiProperty({ enum: ageRanges }) @IsIn(ageRanges) ageRange!: OrphanAgeRange;
  @ApiProperty({ enum: regions }) @IsIn(regions) region!: string;
  @ApiProperty({ enum: orphanNeeds, isArray: true })
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(5) @ArrayUnique() @IsIn(orphanNeeds, { each: true })
  needs!: OrphanNeed[];
}

class OrphanStepDto {
  @ApiProperty() @IsInt() @Min(1) @Max(4) step!: number;
  @ApiPropertyOptional({ enum: [...registryStatuses] })
  @IsOptional()
  @IsIn(registryStatuses)
  registryStatus?: RegistryStatus;
}

class OrphanBallotDto {
  @ApiProperty() @IsBoolean() approved!: boolean;
}

class OrphanUploadDto extends OmitType(UploadDto, ['type']) {
  @ApiProperty({ enum: ['GUARDIAN_CONSENT', 'PRIVATE_PROFILE'] })
  @IsIn(['GUARDIAN_CONSENT', 'PRIVATE_PROFILE'])
  type!: OrphanDocumentKind;
}

@Injectable()
class Orphans {
  constructor(private readonly db: Database, private readonly clock: Clock, private readonly storage: Storage) {}

  async assignStaff(actor: Actor, dto: AssignFundStaffDto) {
    await this.db.atomic(async (tx) => {
      const key = { fundId: dto.fundId, userId: dto.userId };
      if (dto.assigned)
        await tx.fundStaff.upsert({ where: { fundId_userId: key }, create: key, update: {} });
      else
        await tx.fundStaff.deleteMany({ where: key });
      await audit(tx, 'FUND_STAFF_CHANGED', dto.fundId, actor.id, { userId: dto.userId, assigned: dto.assigned });
    });
    return { assigned: dto.assigned };
  }

  list() {
    return this.db.orphanProfile.findMany({
      where: { publishedAt: { not: null }, verificationLevel: 5 },
      orderBy: [{ publishedAt: 'desc' }, { id: 'asc' }],
      take: 50,
      select: orphanPublicFields,
    });
  }

  async publicDetail(id: string) {
    const profile = await this.db.orphanProfile.findFirst({
      where: { id, publishedAt: { not: null }, verificationLevel: 5 },
      select: orphanPublicFields,
    });
    if (!profile) throw new NotFoundException('ORPHAN_PROFILE_NOT_FOUND');
    return profile;
  }

  workspace(actor: Actor) {
    return this.db.orphanProfile.findMany({
      where: { fund: { staff: { some: { userId: actor.id } } } },
      take: 100,
      orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
      select: { ...orphanPublicFields, verificationLevel: true, fundId: true, publishedAt: true },
    });
  }

  staffDetail(id: string, actor: Actor) {
    return this.db.atomic(async (tx) => {
      await requireStaffProfile(tx, id, actor);
      const profile = await tx.orphanProfile.findUniqueOrThrow({
        where: { id },
        select: {
          ...orphanPublicFields, fundId: true, verificationLevel: true, registryStatus: true,
          publishedAt: true, votes: { select: { voterId: true, roles: true, approved: true } },
          documents: { select: { id: true, kind: true, verifiedAt: true } },
        },
      });
      await audit(tx, 'ORPHAN_PRIVATE_PROFILE_VIEWED', id, actor.id);
      const { votes, ...details } = profile;
      return { ...details, commission: commissionStatus(votes) };
    });
  }

  create(actor: Actor, dto: OrphanCreateDto) {
    return this.db.atomic(async (tx) => {
      await requireFundStaff(tx, dto.fundId, actor.id);
      const profile = await tx.orphanProfile.create({ data: dto, select: { id: true } });
      await audit(tx, 'ORPHAN_PROFILE_CREATED', profile.id, actor.id);
      return profile;
    });
  }

  step(id: string, actor: Actor, dto: OrphanStepDto) {
    return this.db.atomic(async (tx) => {
      const profile = await requireStaffProfile(tx, id, actor);
      if (profile.verificationLevel !== dto.step - 1) throw new ConflictException('ORPHAN_STEP_OUT_OF_ORDER');
      if ((dto.step === 2) !== Boolean(dto.registryStatus))
        throw new BadRequestException('ORPHAN_REGISTRY_STATUS_REQUIRED');
      if (dto.step === 3 && !(await tx.orphanDocument.count({
        where: { profileId: id, kind: 'GUARDIAN_CONSENT', verifiedAt: { not: null } },
      }))) throw new ConflictException('GUARDIAN_CONSENT_REQUIRED');
      await tx.orphanProfile.update({
        where: { id }, data: { verificationLevel: dto.step, registryStatus: dto.registryStatus },
      });
      await audit(tx, 'ORPHAN_VERIFICATION_STEP', id, actor.id, { step: dto.step, registryStatus: dto.registryStatus });
      return { verificationLevel: dto.step };
    });
  }

  vote(id: string, actor: Actor, dto: OrphanBallotDto) {
    return this.db.atomic(async (tx) => {
      const profile = await requireStaffProfile(tx, id, actor);
      if (profile.verificationLevel !== 4) throw new ConflictException('ORPHAN_VOTING_UNAVAILABLE');
      await tx.orphanVote.upsert({
        where: { profileId_voterId: { profileId: id, voterId: actor.id } },
        create: { profileId: id, voterId: actor.id, roles: actor.roles, approved: dto.approved },
        update: { roles: actor.roles, approved: dto.approved },
      });
      await audit(tx, 'ORPHAN_COMMISSION_VOTE', id, actor.id, { approved: dto.approved });
      return commissionStatus(await tx.orphanVote.findMany({ where: { profileId: id } }));
    });
  }

  publish(id: string, actor: Actor) {
    return this.db.atomic(async (tx) => {
      const profile = await requireStaffProfile(tx, id, actor);
      if (profile.publishedAt) return { published: true };
      if (profile.verificationLevel !== 4 ||
          !commissionStatus(await tx.orphanVote.findMany({ where: { profileId: id } })).approved)
        throw new ConflictException('COMMISSION_APPROVAL_REQUIRED');
      const consent = await tx.orphanDocument.findFirst({
        where: { profileId: id, kind: 'GUARDIAN_CONSENT', verifiedAt: { not: null } },
        select: { id: true },
      });
      if (!consent) throw new ConflictException('GUARDIAN_CONSENT_REQUIRED');
      await tx.orphanProfile.update({
        where: { id }, data: { verificationLevel: 5, publishedAt: this.clock.now() },
      });
      await audit(tx, 'ORPHAN_PROFILE_PUBLISHED', id, actor.id);
      return { published: true };
    });
  }

  upload(id: string, actor: Actor, dto: OrphanUploadDto) {
    return this.db.atomic(async (tx) => {
      const profile = await requireStaffProfile(tx, id, actor);
      if (profile.publishedAt) throw new ConflictException('ORPHAN_PROFILE_PUBLISHED');
      const key = 'orphan-private/' + id + '/' + randomUUID();
      const target = await this.storage.put(key, dto.contentType, dto.contentLength);
      const doc = await tx.orphanDocument.create({
        data: { profileId: id, kind: dto.type, storageKey: key }, select: { id: true },
      });
      await audit(tx, 'ORPHAN_DOCUMENT_UPLOAD', doc.id, actor.id);
      return { ...doc, ...target };
    });
  }

  viewDocument(docId: string, actor: Actor) {
    return this.db.atomic(async (tx) => {
      const doc = await tx.orphanDocument.findUniqueOrThrow({ where: { id: docId } });
      await requireStaffProfile(tx, doc.profileId, actor);
      const url = await this.storage.get(doc.storageKey);
      await audit(tx, 'ORPHAN_DOCUMENT_VIEW', docId, actor.id);
      return { url, expiresIn: 300 };
    });
  }

  async verifyDocument(docId: string, actor: Actor) {
    const doc = await this.db.orphanDocument.findUniqueOrThrow({ where: { id: docId } });
    await requireStaffProfile(this.db, doc.profileId, actor);
    await this.storage.check(doc.storageKey);
    return this.db.atomic(async (tx) => {
      const profile = await requireStaffProfile(tx, doc.profileId, actor);
      if (profile.publishedAt) throw new ConflictException('ORPHAN_PROFILE_PUBLISHED');
      await tx.orphanDocument.update({ where: { id: docId }, data: { verifiedAt: this.clock.now() } });
      await audit(tx, 'ORPHAN_DOCUMENT_VERIFIED', docId, actor.id);
      return { verified: true };
    });
  }
}

@ApiTags('orphan-profiles')
@Controller('orphans')
class OrphansController {
  constructor(private readonly service: Orphans) {}

  @Public() @Get()
  list() { return this.service.list(); }

  @ApiBearerAuth() @Get('staff')
  workspace(@CurrentActor() actor: Actor) { return this.service.workspace(actor); }

  @ApiBearerAuth() @Roles('ADMIN') @Patch('staff/membership')
  assign(@CurrentActor() actor: Actor, @Body() dto: AssignFundStaffDto) {
    return this.service.assignStaff(actor, dto);
  }

  @ApiBearerAuth() @Get('staff/:id')
  staff(@Param('id', ParseUUIDPipe) id: string, @CurrentActor() actor: Actor) {
    return this.service.staffDetail(id, actor);
  }

  @Public() @Get(':id')
  detail(@Param('id', ParseUUIDPipe) id: string) { return this.service.publicDetail(id); }

  @ApiBearerAuth() @Post()
  create(@CurrentActor() actor: Actor, @Body() dto: OrphanCreateDto) {
    return this.service.create(actor, dto);
  }

  @ApiBearerAuth() @Post(':id/steps')
  step(@Param('id', ParseUUIDPipe) id: string, @CurrentActor() actor: Actor, @Body() dto: OrphanStepDto) {
    return this.service.step(id, actor, dto);
  }

  @ApiBearerAuth() @Roles('COMMISSION', 'RELIGIOUS_ADVISOR') @Post(':id/votes')
  vote(@Param('id', ParseUUIDPipe) id: string, @CurrentActor() actor: Actor, @Body() dto: OrphanBallotDto) {
    return this.service.vote(id, actor, dto);
  }

  @ApiBearerAuth() @Post(':id/publish')
  publish(@Param('id', ParseUUIDPipe) id: string, @CurrentActor() actor: Actor) {
    return this.service.publish(id, actor);
  }

  @ApiBearerAuth() @Post(':id/documents')
  upload(@Param('id', ParseUUIDPipe) id: string, @CurrentActor() actor: Actor, @Body() dto: OrphanUploadDto) {
    return this.service.upload(id, actor, dto);
  }

  @ApiBearerAuth() @Get('documents/:docId')
  document(@Param('docId', ParseUUIDPipe) docId: string, @CurrentActor() actor: Actor) {
    return this.service.viewDocument(docId, actor);
  }

  @ApiBearerAuth() @Patch('documents/:docId/verify')
  verify(@Param('docId', ParseUUIDPipe) docId: string, @CurrentActor() actor: Actor) {
    return this.service.verifyDocument(docId, actor);
  }
}

@Module({
  controllers: [OrphansController, SponsorshipsController],
  providers: [Orphans, Sponsorships, { provide: RecurringPaymentProvider, useClass: MockRecurringPaymentProvider }],
})
export class OrphansModule {}
