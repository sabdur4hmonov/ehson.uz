import { ForbiddenException, NotFoundException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import type { Actor } from './core';

export function sosPilot() {
  if (
    process.env.SOS_ENABLED !== 'true' ||
    !process.env.SOS_PILOT_LAT ||
    !process.env.SOS_PILOT_LNG
  )
    return null;
  const lat = Number(process.env.SOS_PILOT_LAT);
  const lng = Number(process.env.SOS_PILOT_LNG);
  const radius = Number(process.env.SOS_PILOT_RADIUS_METERS ?? 10_000);
  if (
    !Number.isFinite(lat) ||
    !Number.isFinite(lng) ||
    lat < -90 ||
    lat > 90 ||
    lng < -180 ||
    lng > 180 ||
    !Number.isInteger(radius) ||
    radius < 1000 ||
    radius > 50_000
  )
    return null;
  return { lat, lng, radius };
}

export async function requireSosActor(
  tx: Prisma.TransactionClient,
  actor: Actor,
) {
  if (!sosPilot()) throw new NotFoundException('SOS_UNAVAILABLE');
  if (!actor.myidVerified) throw new ForbiddenException('IDENTITY_UNVERIFIED');
  if (
    await tx.sosBan.findUnique({
      where: { userId: actor.id },
      select: { userId: true },
    })
  )
    throw new ForbiddenException('SOS_BANNED');
}

export async function requirePilotLocation(
  tx: Prisma.TransactionClient,
  lat: number,
  lng: number,
) {
  const pilot = sosPilot();
  if (!pilot) throw new NotFoundException('SOS_UNAVAILABLE');
  const [row] = await tx.$queryRaw<{ within: boolean }[]>`
    SELECT ST_DWithin(
      ST_SetSRID(ST_MakePoint(${pilot.lng}, ${pilot.lat}), 4326)::geography,
      ST_SetSRID(ST_MakePoint(${lng}, ${lat}), 4326)::geography,
      ${pilot.radius}
    ) AS "within"`;
  if (!row?.within) throw new ForbiddenException('SOS_OUTSIDE_PILOT');
}

export function approximateSosLocation(latitude: number, longitude: number) {
  const grid = 0.005;
  return {
    lat: Math.round(latitude / grid) * grid,
    lng: Math.round(longitude / grid) * grid,
    accuracyMeters: 500,
  };
}
