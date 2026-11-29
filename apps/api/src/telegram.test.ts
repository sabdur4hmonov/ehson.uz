import { createHmac } from 'node:crypto';
import {
  announcementText,
  closingText,
  splitPublication,
} from './telegram-publication';
import { validateTelegramInitData } from './telegram';

const now = new Date('2026-11-29T12:00:00Z');
const token = '123:fixture-token';

function signedData(fields: Record<string, string>) {
  const data = Object.entries(fields)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, value]) => key + '=' + value)
    .join('\n');
  const secret = createHmac('sha256', 'WebAppData').update(token).digest();
  const hash = createHmac('sha256', secret).update(data).digest('hex');
  return new URLSearchParams({ ...fields, hash }).toString();
}

it('verifies signed Telegram data, including signature, and rejects tampered, duplicated, or expired input', () => {
  const fields = {
    auth_date: String(+now / 1000),
    user: JSON.stringify({ id: 2 ** 48 + 1, first_name: 'Fixture' }),
    signature: 'fixture-signature',
  };
  const raw = signedData(fields);
  expect(validateTelegramInitData(raw, token, now)).toBe(String(2 ** 48 + 1));
  expect(
    validateTelegramInitData(raw.replace('Fixture', 'Edited'), token, now),
  ).toBeNull();
  expect(validateTelegramInitData(raw + '&user=other', token, now)).toBeNull();
  expect(validateTelegramInitData(raw, '123:wrong', now)).toBeNull();
  expect(
    validateTelegramInitData(raw, token, new Date(+now + 301_000)),
  ).toBeNull();
  expect(
    validateTelegramInitData(raw, token, new Date(+now - 31_000)),
  ).toBeNull();
  expect(
    validateTelegramInitData(signedData({ ...fields, user: '{}' }), token, now),
  ).toBeNull();
});

it('formats all mandatory announcement fields and separate zakat in closing summaries', () => {
  const campaign = {
    title: 'Sample',
    purpose: 'Sample purpose',
    targetTiyin: 150_000n,
    deadline: now,
  };
  const fund = {
    name: 'Sample fund',
    bankAccount: '00000000000000000001',
    contacts: 'fund@example.test',
  };
  const announcement = announcementText(campaign, fund);
  expect(announcement).toContain('Sample purpose');
  expect(announcement).toContain('1 500');
  expect(announcement).toContain('17:00');
  expect(announcement).toContain(fund.name);
  expect(announcement).toContain(fund.bankAccount);
  expect(announcement).toContain(fund.contacts);

  const closing = closingText({
    ...campaign,
    closingTotalTiyin: 300_000n,
    closingZakatTiyin: 100_000n,
    closingDonorCount: 2,
  });
  expect(closing).toContain('Shundan zakot');
  expect(closing).toContain('Ehsonchilar soni — 2');
  expect(closing).toContain('Maqsaddan ortiq');

  const long = 'a'.repeat(3699) + '🎗' + 'b'.repeat(150);
  expect(splitPublication(long).join('')).toBe(long);
  expect(splitPublication(long).every((part) => part.length <= 3700)).toBe(
    true,
  );
});
