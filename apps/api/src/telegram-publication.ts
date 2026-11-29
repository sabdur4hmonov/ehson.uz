import { formatMoney } from '@ehson/shared';
import type { Campaign, Fund, Prisma } from '@prisma/client';

const merchantDate = new Intl.DateTimeFormat('uz-Latn', {
  dateStyle: 'medium',
  timeStyle: 'short',
  timeZone: 'Asia/Tashkent',
});

export function announcementText(
  campaign: Pick<Campaign, 'title' | 'purpose' | 'targetTiyin' | 'deadline'>,
  fund: Pick<Fund, 'name' | 'bankAccount' | 'contacts'>,
) {
  return [
    'Yangi ehson e’loni',
    campaign.title,
    'Maqsad — ' + campaign.purpose,
    'Maqsadli summa — ' + formatMoney(campaign.targetTiyin, 'uz-Latn'),
    'Muddat — ' + merchantDate.format(campaign.deadline) + ' (Toshkent vaqti)',
    'Fond — ' + fund.name,
    'Fond hisobi — ' + fund.bankAccount,
    'Aloqa — ' + fund.contacts,
  ].join('\n');
}

export function closingText(
  campaign: Pick<
    Campaign,
    | 'title'
    | 'targetTiyin'
    | 'closingTotalTiyin'
    | 'closingZakatTiyin'
    | 'closingDonorCount'
  >,
) {
  const total = campaign.closingTotalTiyin ?? 0n;
  const overshoot = total - campaign.targetTiyin;
  return [
    'Ehson yig‘imi yakunlandi',
    campaign.title,
    'Jami — ' + formatMoney(total, 'uz-Latn'),
    'Shundan zakot — ' +
      formatMoney(campaign.closingZakatTiyin ?? 0n, 'uz-Latn'),
    'Ehsonchilar soni — ' + (campaign.closingDonorCount ?? 0),
    ...(overshoot > 0n
      ? ['Maqsaddan ortiq — ' + formatMoney(overshoot, 'uz-Latn')]
      : []),
  ].join('\n');
}

export function splitPublication(text: string) {
  const parts: string[] = [];
  const limit = 3700;
  while (text.length > limit) {
    const last = Math.max(
      text.lastIndexOf('\n', limit - 1),
      text.lastIndexOf(' ', limit - 1),
    );
    let end = last > 2000 ? last + 1 : limit;
    if (/[\uD800-\uDBFF]/.test(text[end - 1])) end -= 1;
    parts.push(text.slice(0, end));
    text = text.slice(end);
  }
  return [...parts, text];
}

export async function queueTelegramPublication(
  tx: Prisma.TransactionClient,
  campaign: Campaign,
  kind: 'ANNOUNCED' | 'REPORTED',
  now: Date,
) {
  const text =
    kind === 'ANNOUNCED'
      ? announcementText(
          campaign,
          await tx.fund.findUniqueOrThrow({ where: { id: campaign.fundId } }),
        )
      : closingText(campaign);
  await tx.telegramPublication.createMany({
    data: splitPublication(text).map((part, index) => ({
      campaignId: campaign.id,
      kind,
      part: index,
      text: part,
      availableAt: now,
    })),
    skipDuplicates: true,
  });
}
