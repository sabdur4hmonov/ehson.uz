import { ForbiddenException } from '@nestjs/common';
import type { OrphanNeed, Prisma } from '@prisma/client';
import type { Actor } from './core';

export const orphanNeeds = ['FOOD', 'CLOTHING', 'EDUCATION', 'HEALTH', 'SHELTER'] satisfies OrphanNeed[];

export const orphanPublicFields = {
  id: true, firstName: true, ageRange: true, region: true, needs: true,
} satisfies Prisma.OrphanProfileSelect;

export async function requireFundStaff(tx: Prisma.TransactionClient, fundId: string, userId: string) {
  const membership = await tx.fundStaff.findUnique({ where: { fundId_userId: { fundId, userId } } });
  if (!membership) throw new ForbiddenException('FUND_STAFF_REQUIRED');
}

export async function requireStaffProfile(tx: Prisma.TransactionClient, id: string, actor: Actor) {
  const profile = await tx.orphanProfile.findUniqueOrThrow({ where: { id } });
  await requireFundStaff(tx, profile.fundId, actor.id);
  return profile;
}
