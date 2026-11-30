import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import fontkit from '@pdf-lib/fontkit';
import { formatMoney, type Locale } from '@ehson/shared';
import { PDFDocument, rgb, type PDFPage } from 'pdf-lib';

export type CompanyReport = {
  name: string;
  year: number;
  campaigns: { name: string; sadaqa: bigint; zakat: bigint }[];
};

const labels = {
  'uz-Latn': [
    'Yillik ehson hisoboti',
    'E’lon',
    'Boshqa ehsonlar',
    'Zakot',
    'Jami',
    'Bu yil fondlarga ajratilgan ehsonlar yo‘q.',
  ],
  'uz-Cyrl': [
    'Йиллик эҳсон ҳисоботи',
    'Эълон',
    'Бошқа эҳсонлар',
    'Закот',
    'Жами',
    'Бу йил фондларга ажратилган эҳсонлар йўқ.',
  ],
  ru: [
    'Годовой отчёт о пожертвованиях',
    'Кампания',
    'Другие пожертвования',
    'Закят',
    'Итого',
    'За этот год фондам не зачислены пожертвования.',
  ],
} satisfies Record<Locale, string[]>;

const fontPath = resolve(__dirname, '../assets/fonts/NotoSans-Regular.ttf');
const dark = rgb(0.08, 0.17, 0.14);
const accent = rgb(0.09, 0.35, 0.23);
const rule = rgb(0.83, 0.89, 0.85);

export async function renderCompanyReport(
  report: CompanyReport,
  locale: Locale,
) {
  const [heading, campaignLabel, otherLabel, zakatLabel, totalLabel, empty] =
    labels[locale];
  const pdf = await PDFDocument.create();
  pdf.setTitle(heading + ' ' + report.year);
  pdf.setAuthor('ehson.uz');
  pdf.setLanguage(locale);
  pdf.registerFontkit(fontkit);
  const font = await pdf.embedFont(await readFile(fontPath), { subset: true });
  const available = new Set(font.getCharacterSet());

  function printable(value: string) {
    return Array.from(
      value
        .normalize('NFC')
        .replace(/[\s\p{C}]+/gu, ' ')
        .trim(),
    )
      .map((character) =>
        available.has(character.codePointAt(0)!) ? character : '?',
      )
      .join('');
  }

  function draw(
    page: PDFPage,
    value: string,
    x: number,
    y: number,
    size: number,
    width: number,
    color = dark,
  ) {
    const characters = Array.from(printable(value));
    let text = characters.join('');
    if (font.widthOfTextAtSize(text, size) > width) {
      do {
        characters.pop();
        text = characters.join('') + '…';
      } while (characters.length && font.widthOfTextAtSize(text, size) > width);
    }
    page.drawText(text, { x, y, size, font, color });
  }

  function money(
    page: PDFPage,
    value: string,
    right: number,
    y: number,
    size: number,
    width: number,
  ) {
    const text = printable(value);
    const fitted = Math.min(
      size,
      (size * width) / font.widthOfTextAtSize(text, size),
    );
    const x = right - font.widthOfTextAtSize(text, fitted);
    page.drawText(text, { x, y, size: fitted, font, color: dark });
  }

  function campaignLines(name: string) {
    const lines: string[] = [];
    let remaining = printable(name);
    while (font.widthOfTextAtSize(remaining, 10) > 195) {
      let end = remaining.length;
      while (font.widthOfTextAtSize(remaining.slice(0, end), 10) > 195) end--;
      const space = remaining.lastIndexOf(' ', end);
      const split = space > 0 ? space : end;
      lines.push(remaining.slice(0, split));
      remaining = remaining.slice(split).trimStart();
    }
    return [...lines, remaining];
  }

  function newPage() {
    const page = pdf.addPage([595, 842]);
    draw(page, 'ehson.uz', 44, 790, 12, 100, accent);
    draw(page, heading, 44, 747, 25, 505);
    draw(page, report.name + ' · ' + report.year, 44, 714, 15, 505);
    draw(page, campaignLabel, 44, 646, 10, 200, accent);
    draw(page, otherLabel, 249, 646, 9, 143, accent);
    draw(page, zakatLabel, 399, 646, 9, 150, accent);
    page.drawLine({
      start: { x: 44, y: 635 },
      end: { x: 551, y: 635 },
      thickness: 1,
      color: rule,
    });
    draw(page, String(pdf.getPageCount()), 534, 45, 10, 17);
    return page;
  }

  let page = newPage();
  let y = 613;
  let sadaqa = 0n;
  let zakat = 0n;
  for (const campaign of report.campaigns) {
    const lines = campaignLines(campaign.name);
    const height = 24 + 13 * (lines.length - 1);
    if (y - height < 68) {
      page = newPage();
      y = 613;
    }
    for (const [index, line] of lines.entries()) {
      page.drawText(line, {
        x: 44,
        y: y - 13 * index,
        size: 10,
        font,
        color: dark,
      });
    }
    money(page, formatMoney(campaign.sadaqa, locale), 392, y, 10, 143);
    money(page, formatMoney(campaign.zakat, locale), 549, y, 10, 150);
    sadaqa += campaign.sadaqa;
    zakat += campaign.zakat;
    y -= height;
  }
  if (!report.campaigns.length) {
    draw(page, empty, 44, y, 11, 505);
  }
  const first = pdf.getPage(0);
  draw(
    first,
    totalLabel + '  ' + formatMoney(sadaqa + zakat, locale),
    44,
    677,
    12,
    334,
  );
  money(
    first,
    zakatLabel + '  ' + formatMoney(zakat, locale),
    549,
    677,
    11,
    153,
  );
  return pdf.save();
}
