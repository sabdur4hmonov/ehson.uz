import { PrismaClient, type CampaignState, type Role } from '@prisma/client';
import { DAY_MS } from '@ehson/shared';

const db = new PrismaClient();
const uuid = (index: number) =>
  '61000000-0000-4000-8000-' + index.toString().padStart(12, '0');
const accounts: Role[][] = [
  ['DONOR'],
  ['BENEFICIARY'],
  ['VOLUNTEER'],
  ['COMMISSION'],
  ['RELIGIOUS_ADVISOR'],
  ['ADMIN'],
  ['COMMISSION'],
  ['ADMIN'],
];
const states: CampaignState[] = [
  'DRAFT',
  'SUBMITTED',
  'AUTO_CHECKED',
  'FIELD_VERIFIED',
  'ANNOUNCED',
  'COLLECTING',
  'COLLECTING',
  'REPORTED',
];

async function main() {
  if (process.env.NODE_ENV === 'production')
    throw new Error('SAMPLE_SEED_DISABLED');
  await db.$transaction(async (tx) => {
    const fund = {
      id: uuid(1),
      name: 'Namuna fond',
      legalId: '000000001',
      bankAccount: '00000000000000000001',
      contacts: 'ehson@example.test',
    };
    await tx.fund.upsert({ where: { id: fund.id }, update: {}, create: fund });
    for (const [index, roles] of accounts.entries()) {
      const user = {
        id: uuid(10 + index),
        phone: '+99800000000' + index,
        name: 'Namuna ' + (index + 1),
        roles,
        myidVerified: true,
      };
      await tx.user.upsert({
        where: { id: user.id },
        update: {},
        create: user,
      });
    }
    for (const [index, type] of (
      ['CLINIC', 'VENDOR', 'BENEFICIARY'] as const
    ).entries()) {
      const payee = {
        id: uuid(30 + index),
        type,
        name: 'Namuna oluvchi ' + (index + 1),
        bankAccount: String(index + 2).padStart(20, '0'),
      };
      await tx.payee.upsert({
        where: { id: payee.id },
        update: {},
        create: payee,
      });
    }
    const now = Date.now();
    for (const [index, state] of states.entries()) {
      const id = uuid(40 + index);
      if (await tx.campaign.count({ where: { id } })) continue;
      const announcedAt =
        index >= 4 ? new Date(now - (index === 4 ? 0.5 : 2) * DAY_MS) : null;
      const deadline = new Date(
        now + (index === 5 ? 4 : index === 7 ? -0.5 : 18) * DAY_MS,
      );
      const closedAt = index === 7 ? deadline : null;
      const collectedTiyin = index >= 5 ? 150_000_000n : 0n;
      const zakatCollectedTiyin = index === 6 ? 35_000_000n : 0n;
      await tx.campaign.create({
        data: {
          id,
          state,
          beneficiaryId: uuid(11),
          fundId: fund.id,
          payeeId: uuid(30 + (index % 2)),
          title: 'Namuna ehson ' + (index + 1),
          purpose: 'Ilova sinovi uchun namunaviy xayriya e’loni.',
          region: 'Toshkent',
          category: index % 2 === 0 ? 'MEDICAL' : 'HOUSING',
          riskLevel: index === 5 ? 'LIFE_THREATENING' : 'HEALTH',
          zakatEligible: index === 6,
          targetTiyin: 850_000_000n,
          collectedTiyin,
          zakatCollectedTiyin,
          deadline,
          announcedAt,
          closedAt,
          summaryPublishDueAt: closedAt ? new Date(+closedAt + DAY_MS) : null,
          summaryPublishedAt: closedAt,
          closingTotalTiyin: closedAt ? collectedTiyin : null,
          closingZakatTiyin: closedAt ? zakatCollectedTiyin : null,
          closingDonorCount: closedAt ? 1 : null,
          priority: index === 5 ? 92 : index === 6 ? 68 : 0,
          registryStatus: index >= 3 ? 'NOT_FOUND' : null,
        },
      });
      const steps = index >= 4 ? 5 : index === 3 ? 4 : index === 2 ? 1 : 0;
      for (let step = 1; step <= steps; step++) {
        await tx.verificationStep.create({
          data: { campaignId: id, step, result: true, verifierId: uuid(13) },
        });
      }
      if (steps === 5) {
        for (const voter of [3, 4, 6]) {
          await tx.commissionVote.create({
            data: {
              campaignId: id,
              voterId: uuid(10 + voter),
              roles: accounts[voter],
              approved: true,
            },
          });
        }
      }
      if (collectedTiyin) {
        await tx.donation.create({
          data: {
            campaignId: id,
            donorId: uuid(10),
            type: 'SADAQA',
            amountTiyin: collectedTiyin - zakatCollectedTiyin,
            provider: 'mock',
            providerTxId: uuid(70 + index),
            status: 'PAID',
          },
        });
      }
      if (zakatCollectedTiyin) {
        await tx.donation.create({
          data: {
            campaignId: id,
            donorId: uuid(10),
            type: 'ZAKAT',
            amountTiyin: zakatCollectedTiyin,
            provider: 'mock',
            providerTxId: uuid(80 + index),
            status: 'PAID',
          },
        });
      }
    }
    for (let index = 0; index < 15; index++) {
      const id = uuid(100 + index);
      await tx.mosque.upsert({
        where: { id },
        update: {},
        create: {
          id,
          name: 'Namuna masjid ' + (index + 1),
          source: 'SAMPLE',
          address: 'Namuna manzil',
          region: 'Toshkent',
          district: 'Namuna',
          jumaTime: '12:30',
          wudu: true,
          accessible: index % 2 === 0,
        },
      });
      const lng = 69.22 + (index % 5) * 0.022;
      const lat = 41.26 + Math.floor(index / 5) * 0.037;
      await tx.$executeRaw`UPDATE "Mosque" SET location = ST_SetSRID(ST_MakePoint(${lng}, ${lat}), 4326)::geography WHERE id = ${id} AND location IS NULL`;
    }
  }, { timeout: 60_000 });
}

void main()
  .catch(() => {
    process.stderr.write('SAMPLE_SEED_FAILED\n');
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
