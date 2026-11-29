import { ConflictException } from '@nestjs/common';
import type { Category, PayeeType, Prisma } from '@prisma/client';

export function requireEligiblePayee(category: Category, payeeType?: PayeeType) {
  if (category === 'STUDENT_CONTRACT' && payeeType !== 'UNIVERSITY')
    throw new ConflictException('UNIVERSITY_PAYEE_REQUIRED');
}

export function verifiedDocumentFor(campaignId: string, category: Category): Prisma.CampaignDocumentWhereInput {
  return {
    campaignId,
    verified: true,
    ...(category === 'STUDENT_CONTRACT' ? { type: 'UNIVERSITY_CONTRACT' } : {}),
  };
}
