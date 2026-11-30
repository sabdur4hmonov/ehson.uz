import {
  ArgumentsHost,
  Catch,
  ConflictException,
  ExceptionFilter,
  ForbiddenException,
  Global,
  HttpException,
  Injectable,
  Logger,
  Module,
  OnModuleDestroy,
  ServiceUnavailableException,
} from '@nestjs/common';
import { Prisma, PrismaClient } from '@prisma/client';
import Redis from 'ioredis';
import type { Response } from 'express';
import { reportOperationalError } from './observability';

export interface Actor {
  id: string;
  roles: import('@ehson/shared').Role[];
  myidVerified?: boolean;
}

export function requireIndependentReviewer(
  campaign: { beneficiaryId: string },
  actorId: string,
) {
  if (campaign.beneficiaryId === actorId)
    throw new ForbiddenException('BENEFICIARY_CONFLICT');
}

export function requiredSecret(key: string): string {
  const value = process.env[key];
  if (!value || value.length < 32)
    throw new Error(key + '_MUST_HAVE_AT_LEAST_32_CHARACTERS');
  return value;
}

@Injectable()
export class Database extends PrismaClient implements OnModuleDestroy {
  async onModuleDestroy() {
    await this.$disconnect();
  }

  async atomic<T>(
    work: (tx: Prisma.TransactionClient) => Promise<T>,
    isolationLevel: Prisma.TransactionIsolationLevel = Prisma.TransactionIsolationLevel.Serializable,
  ): Promise<T> {
    for (let attempt = 0; attempt < 4; attempt++) {
      try {
        return await this.$transaction(work, { isolationLevel });
      } catch (error) {
        if (
          !(error instanceof Prisma.PrismaClientKnownRequestError) ||
          error.code !== 'P2034'
        )
          throw error;
      }
    }
    throw new ConflictException('RETRY_TRANSACTION');
  }
}

@Injectable()
export class Cache implements OnModuleDestroy {
  readonly redis = new Redis(
    process.env.REDIS_URL ?? 'redis://127.0.0.1:6380',
    {
      lazyConnect: true,
      maxRetriesPerRequest: 1,
      retryStrategy: (attempt) => (attempt > 3 ? null : 200 * attempt),
    },
  );

  constructor() {
    this.redis.on('error', () =>
      new Logger(Cache.name).warn({ event: 'redis-unavailable' }),
    );
  }

  async onModuleDestroy() {
    this.redis.disconnect();
  }
}

@Injectable()
export class Clock {
  now(): Date {
    return new Date();
  }
}

@Global()
@Module({
  providers: [Database, Cache, Clock],
  exports: [Database, Cache, Clock],
})
export class CoreModule {}

export function audit(
  tx: Prisma.TransactionClient,
  action: string,
  entityId: string,
  actorId?: string,
  metadata?: Prisma.InputJsonObject,
) {
  return tx.auditLog.create({ data: { action, entityId, actorId, metadata } });
}

export function jsonSafe(value: unknown): unknown {
  return JSON.parse(
    JSON.stringify(value, (_key, item: unknown) =>
      typeof item === 'bigint' ? item.toString() : item,
    ),
  );
}

export function devOnly() {
  if (process.env.NODE_ENV === 'production')
    throw new ServiceUnavailableException('PROVIDER_UNAVAILABLE');
}

@Catch()
export class SafeErrors implements ExceptionFilter {
  private readonly logger = new Logger(SafeErrors.name);

  catch(error: unknown, host: ArgumentsHost) {
    const response = host.switchToHttp().getResponse<Response>();
    if (error instanceof HttpException) {
      if (error.getStatus() >= 500) reportOperationalError('api-request-failed');
      const payload = error.getResponse();
      const code =
        typeof payload === 'string'
          ? payload
          : (payload as { message?: unknown }).message;
      response
        .status(error.getStatus())
        .json({
          code:
            typeof code === 'string' && /^[A-Z0-9_]+$/.test(code)
              ? code
              : 'REQUEST_FAILED',
        });
      return;
    }
    if (error instanceof Prisma.PrismaClientKnownRequestError) {
      if (error.code === 'P2025') {
        response.status(404).json({ code: 'NOT_FOUND' });
        return;
      }
      if (['P2002', 'P2003', 'P2004'].includes(error.code)) {
        response.status(409).json({ code: 'DATA_CONFLICT' });
        return;
      }
    }
    this.logger.error({
      event: 'request-failed',
      type: error instanceof Error ? error.name : 'Unknown',
    });
    reportOperationalError('api-request-failed');
    response.status(500).json({ code: 'INTERNAL_ERROR' });
  }
}
