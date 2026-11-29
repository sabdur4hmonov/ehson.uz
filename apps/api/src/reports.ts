import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Get,
  Injectable,
  Module,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Post,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { randomUUID } from 'node:crypto';
import { CurrentActor, Public, Roles } from './auth';
import { publicStates } from './campaigns';
import { Actor, audit, Database } from './core';
import { ReportDto } from './dto';
import { Storage } from './storage';

@Injectable()
class ReportsService {
  constructor(
    private readonly db: Database,
    private readonly storage: Storage,
  ) {}

  async list(campaignId: string, draft = false) {
    return this.db.report
      .findMany({
        where: {
          campaignId,
          ...(draft
            ? {}
            : {
                publishedAt: { not: null },
                campaign: { state: { in: publicStates } },
              }),
        },
        select: {
          id: true,
          type: true,
          text: true,
          publishedAt: true,
          storageKey: true,
        },
        orderBy: { createdAt: 'desc' },
        take: 50,
      })
      .then((rows) =>
        rows.map(({ storageKey, ...row }) => ({
          ...row,
          hasAttachment: Boolean(storageKey),
        })),
      );
  }

  async create(campaignId: string, actor: Actor, dto: ReportDto) {
    const { contentType, contentLength, type, text } = dto;
    if ((contentType == null) !== (contentLength == null))
      throw new BadRequestException('ATTACHMENT_METADATA_REQUIRED');
    const campaign = await this.db.campaign.findUniqueOrThrow({
      where: { id: campaignId },
    });
    if (!['CLOSED', 'REPORTED'].includes(campaign.state))
      throw new ConflictException('REPORT_UNAVAILABLE');
    const storageKey = contentType
      ? 'reports/' + campaignId + '/' + randomUUID()
      : undefined;
    const upload =
      storageKey && contentType && contentLength
        ? await this.storage.put(storageKey, contentType, contentLength)
        : null;
    const report = await this.db.atomic(async (tx) => {
      const report = await tx.report.create({
        data: { campaignId, type, text, storageKey },
      });
      await audit(tx, 'REPORT_CREATED', report.id, actor.id);
      return report;
    });
    return { id: report.id, upload };
  }

  async publish(id: string, actor: Actor) {
    const report = await this.db.report.findUniqueOrThrow({ where: { id } });
    if (report.storageKey) await this.storage.check(report.storageKey);
    return this.db.atomic(async (tx) => {
      const result = await tx.report.updateMany({
        where: { id, publishedAt: null },
        data: { publishedAt: new Date() },
      });
      if (result.count) await audit(tx, 'REPORT_PUBLISHED', id, actor.id);
      return { id, published: true };
    });
  }

  async attachment(id: string, actor?: Actor, privateView = false) {
    const report = await this.db.report.findFirst({
      where: {
        id,
        ...(privateView
          ? {}
          : {
              publishedAt: { not: null },
              campaign: { state: { in: publicStates } },
            }),
      },
    });
    if (!report?.storageKey)
      throw new NotFoundException('ATTACHMENT_NOT_FOUND');
    const url = await this.storage.get(report.storageKey);
    if (privateView) await audit(this.db, 'REPORT_VIEW', id, actor?.id);
    return { url, expiresIn: 300 };
  }
}

@ApiTags('reports')
@Controller('reports')
class ReportController {
  constructor(private readonly service: ReportsService) {}

  @Public() @Get('campaign/:campaignId') list(
    @Param('campaignId', ParseUUIDPipe) id: string,
  ) {
    return this.service.list(id);
  }
  @Public()
  @Get(':id/attachment')
  attachment(@Param('id', ParseUUIDPipe) id: string) {
    return this.service.attachment(id);
  }

  @ApiBearerAuth()
  @Roles('ADMIN')
  @Get('campaign/:campaignId/review')
  review(@Param('campaignId', ParseUUIDPipe) id: string) {
    return this.service.list(id, true);
  }

  @ApiBearerAuth()
  @Roles('ADMIN')
  @Get(':id/review-attachment')
  reviewAttachment(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentActor() actor: Actor,
  ) {
    return this.service.attachment(id, actor, true);
  }

  @ApiBearerAuth()
  @Roles('ADMIN')
  @Post('campaign/:campaignId')
  create(
    @Param('campaignId', ParseUUIDPipe) id: string,
    @CurrentActor() actor: Actor,
    @Body() dto: ReportDto,
  ) {
    return this.service.create(id, actor, dto);
  }

  @ApiBearerAuth()
  @Roles('ADMIN')
  @Post(':id/publish')
  publish(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentActor() actor: Actor,
  ) {
    return this.service.publish(id, actor);
  }
}

@Module({ providers: [ReportsService], controllers: [ReportController] })
export class ReportsModule {}
