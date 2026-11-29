import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import fontkit from '@pdf-lib/fontkit';
import type { Locale } from '@ehson/shared';
import { PDFDocument, rgb, type PDFFont } from 'pdf-lib';

type Certificate = {
  id: string;
  name: string;
  title: string;
  organizerName: string;
  startsAt: Date;
  serviceMinutes: number;
};

const translations = {
  'uz-Latn': [
    'Ishtirok sertifikati',
    'Hasharda qatnashgan ko‘ngilli',
    'Tadbir',
    'Tashkilotchi',
    'Sana',
    'Xizmat vaqti',
    'daq.',
  ],
  'uz-Cyrl': [
    'Иштирок сертификати',
    'Ҳашарда қатнашган кўнгилли',
    'Тадбир',
    'Ташкилотчи',
    'Сана',
    'Хизмат вақти',
    'дақ.',
  ],
  ru: [
    'Сертификат об участии',
    'Волонтёр, принявший участие',
    'Мероприятие',
    'Организатор',
    'Дата',
    'Время работы',
    'мин.',
  ],
} satisfies Record<Locale, string[]>;

const fontPath = resolve(__dirname, '../assets/fonts/NotoSans-Regular.ttf');

function fit(value: string, font: PDFFont, size: number, width: number) {
  if (font.widthOfTextAtSize(value, size) <= width) return value;
  const characters = Array.from(value);
  while (
    characters.length &&
    font.widthOfTextAtSize(characters.join('') + '…', size) > width
  )
    characters.pop();
  return characters.join('') + '…';
}

export async function hasharCertificate(item: Certificate, locale: Locale) {
  const [heading, intro, event, organizer, dateLabel, duration, minutes] =
    translations[locale];
  const pdf = await PDFDocument.create();
  pdf.setTitle(heading);
  pdf.setLanguage(locale);
  pdf.setAuthor('ehson.uz');
  pdf.registerFontkit(fontkit);
  const font = await pdf.embedFont(await readFile(fontPath), { subset: true });
  const available = new Set(font.getCharacterSet());
  const page = pdf.addPage([720, 500]);
  const dark = rgb(0.07, 0.18, 0.14);
  const accent = rgb(0.09, 0.35, 0.23);
  const muted = rgb(0.28, 0.37, 0.33);

  function draw(
    value: string,
    x: number,
    y: number,
    size: number,
    color = dark,
    width = 590,
  ) {
    const text = Array.from(
      value
        .normalize('NFC')
        .replace(/[\s\p{C}]+/gu, ' ')
        .trim(),
    )
      .map((character) =>
        available.has(character.codePointAt(0)!) ? character : '?',
      )
      .join('');
    page.drawText(fit(text, font, size, width), { x, y, size, color, font });
  }

  page.drawRectangle({
    x: 24,
    y: 24,
    width: 672,
    height: 452,
    borderWidth: 1.2,
    borderColor: accent,
  });
  page.drawRectangle({ x: 52, y: 433, width: 31, height: 4, color: accent });
  draw('ehson.uz', 52, 406, 13, accent);
  draw(heading, 52, 350, 32);
  draw(intro, 52, 311, 13, muted);
  draw(item.name, 52, 266, 27);
  page.drawLine({
    start: { x: 52, y: 238 },
    end: { x: 668, y: 238 },
    thickness: 0.7,
    color: muted,
  });

  const date = new Intl.DateTimeFormat(locale, {
    dateStyle: 'long',
    timeZone: 'Asia/Tashkent',
  }).format(item.startsAt);
  const rows = [
    [event, item.title],
    [organizer, item.organizerName],
    [dateLabel, date],
    [duration, `${item.serviceMinutes} ${minutes}`],
  ];
  for (const [index, [label, value]] of rows.entries()) {
    const y = 202 - index * 32;
    draw(label, 52, y, 12, muted, 155);
    draw(value, 227, y, 14, dark, 432);
  }
  draw(item.id, 52, 51, 10, muted);
  return pdf.save();
}
