import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  ForbiddenException,
  Get,
  Injectable,
  Module,
  NotFoundException,
  Param,
  ParseIntPipe,
  ParseUUIDPipe,
  Post,
  Query,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiProperty,
  ApiPropertyOptional,
  ApiTags,
} from '@nestjs/swagger';
import type { Khatm, Prisma } from '@prisma/client';
import { randomBytes } from 'node:crypto';
import {
  IsDateString,
  IsIn,
  IsOptional,
  IsString,
  Length,
  Matches,
} from 'class-validator';
import { CurrentActor, Public } from './auth';
import { Actor, Clock, Database } from './core';

class KhatmInviteDto {
  @ApiPropertyOptional()
  @IsOptional()
  @Matches(/^[A-Za-z0-9_-]{32}$/)
  invite?: string;
}

class KhatmDeadlineDto {
  @ApiProperty() @IsDateString() deadline!: string;
}

class KhatmCreateDto extends KhatmDeadlineDto {
  @ApiProperty() @IsString() @Length(1, 120) title!: string;
  @ApiProperty() @IsString() @Length(1, 240) intention!: string;
  @ApiProperty({ enum: ['PUBLIC', 'INVITE'] })
  @IsIn(['PUBLIC', 'INVITE'])
  visibility!: 'PUBLIC' | 'INVITE';
}

const numberOfParts = 30;

@Injectable()
export class Khatms {
  constructor(
    private readonly db: Database,
    private readonly clock: Clock,
  ) {}

  list() {
    return this.db.khatm.findMany({
      where: {
        visibility: 'PUBLIC',
        deadline: { gt: this.clock.now() },
        completedAt: null,
      },
      orderBy: [{ deadline: 'asc' }, { id: 'asc' }],
      take: 50,
      select: { id: true, title: true, intention: true, deadline: true },
    });
  }

  async detail(id: string, actor?: Actor, invite?: string) {
    const khatm = await this.db.khatm.findUnique({
      where: { id },
      include: {
        parts: {
          orderBy: { juz: 'asc' },
          select: { juz: true, status: true, assigneeId: true },
        },
        next: { select: { id: true } },
      },
    });
    const group = this.requireAccess(khatm, actor?.id, invite);
    const owner = group.ownerId === actor?.id;
    let readingUrl: string | null = null;
    if (process.env.KHATM_READING_URL) {
      const url = new URL(process.env.KHATM_READING_URL);
      if (url.protocol === 'https:') readingUrl = url.href;
    }
    return {
      id,
      title: group.title,
      intention: group.intention,
      visibility: group.visibility,
      deadline: group.deadline,
      completedAt: group.completedAt,
      owner,
      inviteCode: owner ? group.inviteCode : undefined,
      nextId: owner ? khatm?.next?.id : undefined,
      readingUrl,
      reviewStatus: readingUrl ? null : 'PENDING_EXPERTISE',
      parts: khatm?.parts.map(({ juz, status, assigneeId }) => ({
        juz,
        status,
        mine: assigneeId !== null && assigneeId === actor?.id,
      })),
    };
  }

  create(actor: Actor, dto: KhatmCreateDto) {
    const title = dto.title.trim();
    const intention = dto.intention.trim();
    if (!title || !intention)
      throw new BadRequestException('KHATM_TEXT_REQUIRED');
    return this.createGroup(this.db, actor.id, {
      title,
      intention,
      deadline: this.deadline(dto.deadline),
      visibility: dto.visibility,
    });
  }

  nextRound(id: string, actor: Actor, dto: KhatmDeadlineDto) {
    return this.db.atomic(async (tx) => {
      const group = this.requireAccess(
        await tx.khatm.findUnique({ where: { id } }),
        actor.id,
      );
      if (group.ownerId !== actor.id)
        throw new ForbiddenException('KHATM_OWNER_REQUIRED');
      if (!group.completedAt)
        throw new ConflictException('KHATM_NOT_COMPLETED');
      const existing = await tx.khatm.findUnique({
        where: { previousId: id },
        select: { id: true, inviteCode: true },
      });
      return (
        existing ??
        this.createGroup(tx, actor.id, {
          previousId: id,
          title: group.title,
          intention: group.intention,
          visibility: group.visibility,
          deadline: this.deadline(dto.deadline),
        })
      );
    });
  }

  take(id: string, juz: number, actor: Actor, dto: KhatmInviteDto) {
    return this.db.atomic(async (tx) => {
      const group = this.requireAccess(
        await tx.khatm.findUnique({ where: { id } }),
        actor.id,
        dto.invite,
      );
      const now = this.clock.now();
      this.requireOpen(group, now);
      const key = { khatmId_juz: { khatmId: id, juz } };
      const part = await tx.khatmPart.findUniqueOrThrow({ where: key });
      if (part.status === 'DONE')
        throw new ConflictException('KHATM_PART_TAKEN');
      const active = part.takenAt && part.takenAt > this.cutoff(now);
      if (active && part.assigneeId !== actor.id)
        throw new ConflictException('KHATM_PART_TAKEN');
      if (!active) {
        await tx.khatmPart.update({
          where: key,
          data: { assigneeId: actor.id, takenAt: now, status: 'TAKEN' },
        });
      }
      return { juz, status: 'TAKEN' };
    });
  }

  done(id: string, juz: number, actor: Actor, dto: KhatmInviteDto) {
    return this.db.atomic(async (tx) => {
      const group = this.requireAccess(
        await tx.khatm.findUnique({ where: { id } }),
        actor.id,
        dto.invite,
      );
      const key = { khatmId_juz: { khatmId: id, juz } };
      const part = await tx.khatmPart.findUniqueOrThrow({ where: key });
      if (part.assigneeId !== actor.id)
        throw new ForbiddenException('KHATM_PART_OWNER_REQUIRED');
      if (part.status === 'DONE')
        return { juz, completed: Boolean(group.completedAt) };
      const now = this.clock.now();
      this.requireOpen(group, now);
      if (!part.takenAt || part.takenAt <= this.cutoff(now))
        throw new ConflictException('KHATM_PART_RELEASED');
      await tx.khatmPart.update({
        where: key,
        data: { doneAt: now, status: 'DONE' },
      });
      const completed = !(await tx.khatmPart.count({
        where: { khatmId: id, status: { not: 'DONE' } },
      }));
      if (completed) {
        const participants = await tx.khatmPart.findMany({
          where: { khatmId: id },
          distinct: ['assigneeId'],
          select: { assigneeId: true },
        });
        await tx.khatm.update({ where: { id }, data: { completedAt: now } });
        await tx.khatmNotice.createMany({
          data: [
            ...new Set([
              group.ownerId,
              ...participants.flatMap((part) => part.assigneeId ?? []),
            ]),
          ].map((userId) => ({ khatmId: id, userId, createdAt: now })),
          skipDuplicates: true,
        });
      }
      return { juz, completed };
    });
  }

  releaseOverdue() {
    return this.db.khatmPart.updateMany({
      where: {
        status: 'TAKEN',
        takenAt: { lte: this.cutoff(this.clock.now()) },
      },
      data: { status: 'FREE', assigneeId: null, takenAt: null },
    });
  }

  notices(actor: Actor) {
    return this.db.khatmNotice.findMany({
      where: { userId: actor.id, readAt: null },
      orderBy: { createdAt: 'desc' },
      take: 50,
      select: {
        khatmId: true,
        createdAt: true,
        khatm: { select: { title: true } },
      },
    });
  }

  async readNotice(id: string, actor: Actor) {
    await this.db.khatmNotice.updateMany({
      where: { khatmId: id, userId: actor.id, readAt: null },
      data: { readAt: this.clock.now() },
    });
    return { recorded: true };
  }

  private requireAccess<T extends Khatm>(
    group: T | null,
    userId?: string,
    invite?: string,
  ): T {
    if (
      !group ||
      (group.visibility === 'INVITE' &&
        group.ownerId !== userId &&
        group.inviteCode !== invite)
    )
      throw new NotFoundException('KHATM_NOT_FOUND');
    return group;
  }

  private requireOpen(group: Khatm, now: Date) {
    if (group.completedAt || group.deadline <= now)
      throw new ConflictException('KHATM_CLOSED');
  }

  private deadline(value: string) {
    const deadline = new Date(value);
    if (!(deadline > this.clock.now()))
      throw new BadRequestException('KHATM_DEADLINE_REQUIRED');
    return deadline;
  }

  private cutoff(now: Date) {
    const hours = Number(process.env.KHATM_PART_HOLD_HOURS ?? '72');
    if (!Number.isInteger(hours) || hours < 1 || hours > 8760)
      throw new Error('Invalid KHATM_PART_HOLD_HOURS');
    return new Date(+now - hours * 3_600_000);
  }

  private createGroup(
    tx: Prisma.TransactionClient,
    ownerId: string,
    data: Pick<Khatm, 'title' | 'intention' | 'visibility' | 'deadline'> & {
      previousId?: string;
    },
  ) {
    return tx.khatm.create({
      data: {
        ...data,
        ownerId,
        inviteCode: randomBytes(24).toString('base64url'),
        parts: {
          createMany: {
            data: Array.from({ length: numberOfParts }, (_, i) => ({
              juz: i + 1,
            })),
          },
        },
      },
      select: { id: true, inviteCode: true },
    });
  }
}

@ApiTags('khatms')
@Controller('khatms')
class KhatmsController {
  constructor(private readonly khatms: Khatms) {}

  @Public()
  @Get()
  list() {
    return this.khatms.list();
  }

  @ApiBearerAuth()
  @Get('notices')
  notices(@CurrentActor() actor: Actor) {
    return this.khatms.notices(actor);
  }

  @ApiBearerAuth()
  @Post('notices/:id/read')
  read(@Param('id', ParseUUIDPipe) id: string, @CurrentActor() actor: Actor) {
    return this.khatms.readNotice(id, actor);
  }

  @Public()
  @Get(':id')
  detail(
    @Param('id', ParseUUIDPipe) id: string,
    @Query() dto: KhatmInviteDto,
    @CurrentActor() actor?: Actor,
  ) {
    return this.khatms.detail(id, actor, dto.invite);
  }

  @ApiBearerAuth()
  @Post()
  create(@Body() dto: KhatmCreateDto, @CurrentActor() actor: Actor) {
    return this.khatms.create(actor, dto);
  }

  @ApiBearerAuth()
  @Post(':id/rounds')
  next(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: KhatmDeadlineDto,
    @CurrentActor() actor: Actor,
  ) {
    return this.khatms.nextRound(id, actor, dto);
  }

  @ApiBearerAuth()
  @Post(':id/parts/:juz/take')
  take(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('juz', ParseIntPipe) juz: number,
    @Body() dto: KhatmInviteDto,
    @CurrentActor() actor: Actor,
  ) {
    return this.khatms.take(id, juz, actor, dto);
  }

  @ApiBearerAuth()
  @Post(':id/parts/:juz/done')
  done(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('juz', ParseIntPipe) juz: number,
    @Body() dto: KhatmInviteDto,
    @CurrentActor() actor: Actor,
  ) {
    return this.khatms.done(id, juz, actor, dto);
  }
}

@Module({
  controllers: [KhatmsController],
  providers: [Khatms],
  exports: [Khatms],
})
export class KhatmsModule {}
