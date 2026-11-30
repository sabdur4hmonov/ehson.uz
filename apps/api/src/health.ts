import {
  Controller,
  Get,
  Header,
  Module,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Public } from './auth';
import { Cache, Database } from './core';
import { Storage } from './storage';

@ApiTags('health')
@Public()
@Controller('health')
class HealthController {
  constructor(
    private readonly db: Database,
    private readonly cache: Cache,
    private readonly storage: Storage,
  ) {}

  @Header('Cache-Control', 'no-store')
  @Get('live')
  live() {
    return { status: 'live' };
  }

  @Header('Cache-Control', 'no-store')
  @Get('ready')
  async ready() {
    try {
      await Promise.all([
        this.db.$queryRaw`SELECT 1`,
        this.cache.redis.ping(),
        this.storage.ready(),
      ]);
      return { status: 'ready' };
    } catch {
      throw new ServiceUnavailableException('DEPENDENCY_UNAVAILABLE');
    }
  }
}

@Module({ controllers: [HealthController] })
export class HealthModule {}
