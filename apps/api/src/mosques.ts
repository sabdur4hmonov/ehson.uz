import {
  Body,
  Controller,
  Delete,
  Get,
  Injectable,
  Module,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Prisma } from '@prisma/client';
import { CurrentActor, Public, Roles } from './auth';
import { Actor, audit, Database } from './core';
import { MosqueDto, NearbyDto } from './dto';

const projection = Prisma.sql`id, name, address, region, district, "jumaTime", imam, "womenSection", wudu, parking, accessible, source,
  ST_Y(location::geometry) AS lat, ST_X(location::geometry) AS lng`;

@Injectable()
class MosqueService {
  constructor(private readonly db: Database) {}

  nearby(query: NearbyDto) {
    const point = Prisma.sql`ST_SetSRID(ST_MakePoint(${query.lng}, ${query.lat}), 4326)::geography`;
    return this.db
      .$queryRaw`SELECT ${projection}, ST_Distance(location, ${point}) AS "distanceMeters"
      FROM "Mosque" WHERE ST_DWithin(location, ${point}, ${query.radiusKm * 1000})
      ORDER BY "distanceMeters", id LIMIT 50`;
  }

  list() {
    return this.db
      .$queryRaw`SELECT ${projection} FROM "Mosque" ORDER BY name, id LIMIT 100`;
  }

  async save(actor: Actor, dto: MosqueDto, id?: string) {
    const { lat, lng, ...data } = dto;
    return this.db.atomic(async (tx) => {
      const mosque = id
        ? await tx.mosque.update({ where: { id }, data })
        : await tx.mosque.create({ data });
      await tx.$executeRaw`UPDATE "Mosque" SET location = ST_SetSRID(ST_MakePoint(${lng}, ${lat}), 4326)::geography WHERE id = ${mosque.id}`;
      await audit(
        tx,
        id ? 'MOSQUE_UPDATED' : 'MOSQUE_CREATED',
        mosque.id,
        actor.id,
      );
      return { ...mosque, lat, lng };
    });
  }

  async remove(actor: Actor, id: string) {
    return this.db.atomic(async (tx) => {
      await tx.mosque.delete({ where: { id } });
      await audit(tx, 'MOSQUE_DELETED', id, actor.id);
      return { id };
    });
  }
}

@ApiTags('mosques')
@Controller('mosques')
class MosqueController {
  constructor(private readonly service: MosqueService) {}
  @Public() @Get('nearby') nearby(@Query() dto: NearbyDto) {
    return this.service.nearby(dto);
  }
  @ApiBearerAuth() @Roles('ADMIN') @Get() list() {
    return this.service.list();
  }
  @ApiBearerAuth() @Roles('ADMIN') @Post() add(
    @CurrentActor() actor: Actor,
    @Body() dto: MosqueDto,
  ) {
    return this.service.save(actor, dto);
  }
  @ApiBearerAuth() @Roles('ADMIN') @Put(':id') edit(
    @CurrentActor() actor: Actor,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: MosqueDto,
  ) {
    return this.service.save(actor, dto, id);
  }
  @ApiBearerAuth() @Roles('ADMIN') @Delete(':id') remove(
    @CurrentActor() actor: Actor,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.service.remove(actor, id);
  }
}
@Module({ providers: [MosqueService], controllers: [MosqueController] })
export class MosquesModule {}
