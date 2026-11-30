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
} from '@nestjs/common';
import { ApiBearerAuth, ApiProperty, ApiTags } from '@nestjs/swagger';
import type {
  InKindCategory,
  InKindDirection,
  InKindUnit,
  Prisma,
} from '@prisma/client';
import {
  IsBoolean,
  IsIn,
  IsInt,
  IsString,
  IsUUID,
  Length,
  Matches,
  Max,
  Min,
} from 'class-validator';
import { randomBytes } from 'node:crypto';
import { CurrentActor, Public, Roles } from './auth';
import { Actor, Clock, Database, audit } from './core';
import { requireFundStaff } from './orphan-policy';
import { regions } from './regions';
import { requireActiveVolunteer } from './volunteers';

const directions = ['OFFER', 'REQUEST'] satisfies InKindDirection[];
const categories = [
  'CLOTHING',
  'FOOD',
  'APPLIANCES',
  'BOOKS',
  'HOUSEHOLD',
] satisfies InKindCategory[];
const units = ['ITEM', 'PACK', 'KILOGRAM'] satisfies InKindUnit[];

class ListingDto {
  @ApiProperty() @IsUUID() fundId!: string;
  @ApiProperty({ enum: directions })
  @IsIn(directions)
  direction!: InKindDirection;
  @ApiProperty({ enum: categories })
  @IsIn(categories)
  category!: InKindCategory;
  @ApiProperty({ enum: units }) @IsIn(units) unit!: InKindUnit;
  @ApiProperty() @IsString() @Length(3, 120) itemName!: string;
  @ApiProperty({ enum: [...regions] }) @IsIn(regions) region!: string;
  @ApiProperty() @IsInt() @Min(1) @Max(100000) quantity!: number;
}

class ReviewDto {
  @ApiProperty() @IsBoolean() approved!: boolean;
}

class VolunteerDto {
  @ApiProperty() @IsUUID() volunteerId!: string;
}

class AssignDto extends VolunteerDto {
  @ApiProperty() @IsUUID() offerId!: string;
  @ApiProperty() @IsUUID() requestId!: string;
  @ApiProperty() @IsInt() @Min(1) @Max(100000) quantity!: number;
  @ApiProperty() @IsString() @Length(4, 200) pickupSite!: string;
  @ApiProperty() @IsString() @Length(4, 200) deliverySite!: string;
}

class HandoverDto {
  @ApiProperty() @Matches(/^[0-9a-f]{12}$/i) code!: string;
}

const listingFields = {
  id: true,
  direction: true,
  itemName: true,
  category: true,
  unit: true,
  quantity: true,
  reservedQuantity: true,
  region: true,
  fund: { select: { id: true, name: true } },
} satisfies Prisma.InKindListingSelect;

const participation = {
  offer: {
    select: { ownerId: true, fundId: true, itemName: true, unit: true },
  },
  request: { select: { ownerId: true, itemName: true } },
} satisfies Prisma.InKindDeliveryInclude;

const makeCode = () => randomBytes(6).toString('hex');

@Injectable()
class Natura {
  constructor(
    private readonly db: Database,
    private readonly clock: Clock,
  ) {}

  catalog() {
    return this.db.inKindListing.findMany({
      where: {
        state: 'PUBLISHED',
        reservedQuantity: { lt: this.db.inKindListing.fields.quantity },
      },
      select: listingFields,
      take: 100,
      orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
    });
  }

  funds() {
    return this.db.fund.findMany({
      select: { id: true, name: true },
      orderBy: { name: 'asc' },
    });
  }

  create(actor: Actor, dto: ListingDto) {
    if (dto.direction === 'REQUEST' && !actor.myidVerified)
      throw new ForbiddenException('IDENTITY_UNVERIFIED');
    return this.db.atomic(async (tx) => {
      if (dto.itemName.trim().length < 3)
        throw new BadRequestException('NATURA_ITEM_INVALID');
      const item = await tx.inKindListing.create({
        data: { ...dto, itemName: dto.itemName.trim(), ownerId: actor.id },
        select: { id: true, state: true },
      });
      await audit(tx, 'NATURA_LISTING_CREATED', item.id, actor.id, {
        direction: dto.direction,
      });
      return item;
    });
  }

  mine(actor: Actor) {
    return this.db.inKindListing.findMany({
      where: { ownerId: actor.id },
      select: { ...listingFields, state: true },
      take: 100,
      orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
    });
  }

  withdraw(actor: Actor, id: string) {
    return this.db.atomic(async (tx) => {
      const result = await tx.inKindListing.updateMany({
        where: {
          id,
          ownerId: actor.id,
          state: { in: ['SUBMITTED', 'PUBLISHED'] },
        },
        data: { state: 'WITHDRAWN' },
      });
      if (!result.count)
        throw new NotFoundException('NATURA_LISTING_NOT_FOUND');
      await audit(tx, 'NATURA_LISTING_WITHDRAWN', id, actor.id);
      return { withdrawn: true };
    });
  }

  async staff(actor: Actor) {
    if (!(await this.db.fundStaff.count({ where: { userId: actor.id } })))
      throw new ForbiddenException('FUND_STAFF_REQUIRED');
    const fund = { staff: { some: { userId: actor.id } } };
    const [listings, deliveries, volunteers] = await Promise.all([
      this.db.inKindListing.findMany({
        where: { fund, state: { in: ['SUBMITTED', 'PUBLISHED'] } },
        select: { ...listingFields, state: true, ownerId: true },
        take: 100,
        orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
      }),
      this.db.inKindDelivery.findMany({
        where: { offer: { fund }, state: { in: ['ASSIGNED', 'PICKED_UP'] } },
        select: {
          id: true,
          state: true,
          quantity: true,
          pickupSite: true,
          deliverySite: true,
          volunteerId: true,
          offer: {
            select: {
              itemName: true,
              unit: true,
              fund: { select: { name: true } },
            },
          },
          request: { select: { itemName: true } },
        },
        take: 100,
        orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
      }),
      this.db.volunteerProfile.findMany({
        where: {
          status: 'ACTIVE',
          skills: { has: 'LOGISTICS' },
          user: { myidVerified: true },
        },
        orderBy: [{ region: 'asc' }, { userId: 'asc' }],
        take: 100,
        select: {
          userId: true,
          region: true,
          user: { select: { name: true } },
        },
      }),
    ]);
    return {
      listings: listings.map(({ ownerId, ...item }) => ({
        ...item,
        canModerate: ownerId !== actor.id,
      })),
      deliveries,
      volunteers: volunteers.map(({ userId, region, user }) => ({
        id: userId,
        region,
        name: user.name,
      })),
    };
  }

  review(actor: Actor, id: string, approved: boolean) {
    return this.db.atomic(async (tx) => {
      const item = await tx.inKindListing.findUniqueOrThrow({ where: { id } });
      await requireFundStaff(tx, item.fundId, actor.id);
      if (item.ownerId === actor.id)
        throw new ForbiddenException('NATURA_INDEPENDENT_REVIEW');
      if (item.state !== 'SUBMITTED')
        throw new ConflictException('NATURA_LISTING_REVIEWED');
      const updated = await tx.inKindListing.update({
        where: { id },
        data: { state: approved ? 'PUBLISHED' : 'REJECTED' },
        select: { state: true },
      });
      await audit(tx, 'NATURA_LISTING_REVIEWED', id, actor.id, { approved });
      return updated;
    });
  }

  private async courier(
    tx: Prisma.TransactionClient,
    actorId: string,
    excluded: string[],
  ) {
    const profile = await requireActiveVolunteer(tx, actorId);
    if (!profile.skills.includes('LOGISTICS') || excluded.includes(actorId))
      throw new ForbiddenException('NATURA_COURIER_REQUIRED');
  }

  assign(actor: Actor, dto: AssignDto) {
    return this.db.atomic(async (tx) => {
      const [offer, request] = await Promise.all([
        tx.inKindListing.findUniqueOrThrow({ where: { id: dto.offerId } }),
        tx.inKindListing.findUniqueOrThrow({ where: { id: dto.requestId } }),
      ]);
      await requireFundStaff(tx, offer.fundId, actor.id);
      if (offer.ownerId === actor.id || request.ownerId === actor.id)
        throw new ForbiddenException('NATURA_INDEPENDENT_REVIEW');
      if (
        offer.direction !== 'OFFER' ||
        request.direction !== 'REQUEST' ||
        offer.state !== 'PUBLISHED' ||
        request.state !== 'PUBLISHED' ||
        offer.fundId !== request.fundId ||
        offer.category !== request.category ||
        offer.unit !== request.unit ||
        offer.region !== request.region ||
        offer.ownerId === request.ownerId
      )
        throw new ConflictException('NATURA_LISTINGS_INCOMPATIBLE');
      const pickupSite = dto.pickupSite.trim();
      const deliverySite = dto.deliverySite.trim();
      if (pickupSite.length < 4 || deliverySite.length < 4)
        throw new BadRequestException('NATURA_SITE_INVALID');
      await this.courier(tx, dto.volunteerId, [
        offer.ownerId,
        request.ownerId,
        actor.id,
      ]);
      if (
        [offer, request].some(
          (item) => item.reservedQuantity + dto.quantity > item.quantity,
        )
      )
        throw new ConflictException('NATURA_QUANTITY_UNAVAILABLE');
      await tx.inKindListing.updateMany({
        where: { id: { in: [offer.id, request.id] } },
        data: { reservedQuantity: { increment: dto.quantity } },
      });
      const delivery = await tx.inKindDelivery.create({
        data: {
          ...dto,
          pickupSite,
          deliverySite,
          pickupCode: makeCode(),
          deliveryCode: makeCode(),
        },
        select: { id: true, state: true },
      });
      await audit(tx, 'NATURA_DELIVERY_ASSIGNED', delivery.id, actor.id);
      return delivery;
    });
  }

  async deliveries(actor: Actor) {
    const deliveries = await this.db.inKindDelivery.findMany({
      where: {
        OR: [
          { offer: { ownerId: actor.id } },
          { request: { ownerId: actor.id } },
          {
            volunteerId: actor.id,
            volunteer: {
              myidVerified: true,
              volunteer: { status: 'ACTIVE', skills: { has: 'LOGISTICS' } },
            },
          },
        ],
      },
      include: participation,
      take: 100,
      orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
    });
    return deliveries.map((item) => {
      const role =
        item.offer.ownerId === actor.id
          ? 'OFFER'
          : item.request.ownerId === actor.id
            ? 'REQUEST'
            : 'VOLUNTEER';
      const open = item.state === 'ASSIGNED' || item.state === 'PICKED_UP';
      return {
        id: item.id,
        itemName: item.offer.itemName,
        unit: item.offer.unit,
        quantity: item.quantity,
        state: item.state,
        role,
        pickupSite: open && role !== 'REQUEST' ? item.pickupSite : undefined,
        deliverySite: open && role !== 'OFFER' ? item.deliverySite : undefined,
        handoverCode:
          role === 'OFFER'
            ? item.pickupCode
            : role === 'REQUEST'
              ? item.deliveryCode
              : null,
      };
    });
  }

  transfer(actor: Actor, id: string, dropoff: boolean, code: string) {
    return this.db.atomic(async (tx) => {
      await this.courier(tx, actor.id, []);
      const item = await tx.inKindDelivery.findFirstOrThrow({
        where: { id, volunteerId: actor.id },
      });
      if (
        item.state === 'DELIVERED' ||
        (!dropoff && item.state === 'PICKED_UP')
      )
        return { state: item.state };
      if (item.state !== (dropoff ? 'PICKED_UP' : 'ASSIGNED'))
        throw new ConflictException('NATURA_DELIVERY_STATE');
      if (
        code.toLowerCase() !== (dropoff ? item.deliveryCode : item.pickupCode)
      )
        throw new ForbiddenException('NATURA_CODE_INVALID');
      const now = this.clock.now();
      const data: Prisma.InKindDeliveryUpdateInput = dropoff
        ? { state: 'DELIVERED', deliveredAt: now, deliveryCode: null }
        : { state: 'PICKED_UP', pickedUpAt: now, pickupCode: null };
      const updated = await tx.inKindDelivery.update({
        where: { id },
        data,
        select: { state: true },
      });
      await audit(
        tx,
        dropoff ? 'NATURA_DELIVERED' : 'NATURA_PICKED_UP',
        id,
        actor.id,
      );
      return updated;
    });
  }

  cancel(actor: Actor, id: string) {
    return this.db.atomic(async (tx) => {
      const delivery = await tx.inKindDelivery.findUniqueOrThrow({
        where: { id },
        include: participation,
      });
      await requireFundStaff(tx, delivery.offer.fundId, actor.id);
      if (delivery.state === 'CANCELLED') return { state: 'CANCELLED' };
      if (delivery.state !== 'ASSIGNED')
        throw new ConflictException('NATURA_DELIVERY_STATE');
      await tx.inKindListing.updateMany({
        where: { id: { in: [delivery.offerId, delivery.requestId] } },
        data: { reservedQuantity: { decrement: delivery.quantity } },
      });
      await tx.inKindDelivery.update({
        where: { id },
        data: { state: 'CANCELLED', pickupCode: null, deliveryCode: null },
      });
      await audit(tx, 'NATURA_DELIVERY_CANCELLED', id, actor.id);
      return { state: 'CANCELLED' };
    });
  }

  reassign(actor: Actor, id: string, volunteerId: string) {
    return this.db.atomic(async (tx) => {
      const delivery = await tx.inKindDelivery.findUniqueOrThrow({
        where: { id },
        include: participation,
      });
      await requireFundStaff(tx, delivery.offer.fundId, actor.id);
      if (delivery.state !== 'ASSIGNED' && delivery.state !== 'PICKED_UP')
        throw new ConflictException('NATURA_DELIVERY_STATE');
      await this.courier(tx, volunteerId, [
        delivery.offer.ownerId,
        delivery.request.ownerId,
        actor.id,
      ]);
      const updated = await tx.inKindDelivery.update({
        where: { id },
        data: { volunteerId },
        select: { state: true },
      });
      await audit(tx, 'NATURA_DELIVERY_REASSIGNED', id, actor.id);
      return updated;
    });
  }
}

@ApiTags('natura')
@ApiBearerAuth()
@Controller('natura')
class NaturaController {
  constructor(private readonly service: Natura) {}
  @Public() @Get('listings') catalog() {
    return this.service.catalog();
  }
  @Get('funds') funds() {
    return this.service.funds();
  }
  @Get('mine') mine(@CurrentActor() actor: Actor) {
    return this.service.mine(actor);
  }
  @Post('listings') create(
    @CurrentActor() actor: Actor,
    @Body() dto: ListingDto,
  ) {
    return this.service.create(actor, dto);
  }
  @Post('listings/:id/withdraw')
  withdraw(
    @CurrentActor() actor: Actor,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.service.withdraw(actor, id);
  }
  @Header('Cache-Control', 'private, no-store')
  @Get('deliveries')
  deliveries(@CurrentActor() actor: Actor) {
    return this.service.deliveries(actor);
  }
  @Post('deliveries/:id/pickup')
  pickup(
    @CurrentActor() actor: Actor,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: HandoverDto,
  ) {
    return this.service.transfer(actor, id, false, dto.code);
  }
  @Post('deliveries/:id/dropoff')
  dropoff(
    @CurrentActor() actor: Actor,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: HandoverDto,
  ) {
    return this.service.transfer(actor, id, true, dto.code);
  }
  @Roles('ADMIN')
  @Header('Cache-Control', 'private, no-store')
  @Get('staff')
  staff(@CurrentActor() actor: Actor) {
    return this.service.staff(actor);
  }
  @Roles('ADMIN')
  @Patch('staff/listings/:id')
  review(
    @CurrentActor() actor: Actor,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ReviewDto,
  ) {
    return this.service.review(actor, id, dto.approved);
  }
  @Roles('ADMIN')
  @Post('staff/deliveries')
  assign(@CurrentActor() actor: Actor, @Body() dto: AssignDto) {
    return this.service.assign(actor, dto);
  }
  @Roles('ADMIN')
  @Post('staff/deliveries/:id/cancel')
  cancel(@CurrentActor() actor: Actor, @Param('id', ParseUUIDPipe) id: string) {
    return this.service.cancel(actor, id);
  }
  @Roles('ADMIN')
  @Patch('staff/deliveries/:id')
  reassign(
    @CurrentActor() actor: Actor,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: VolunteerDto,
  ) {
    return this.service.reassign(actor, id, dto.volunteerId);
  }
}

@Module({ providers: [Natura], controllers: [NaturaController] })
export class NaturaModule {}
