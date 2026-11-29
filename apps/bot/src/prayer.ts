import { readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import type { Locale } from '@ehson/shared';

const zone = 'Asia/Tashkent';
const dateFormat = new Intl.DateTimeFormat('en-CA', {
  timeZone: zone,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});
const timeFormat = new Intl.DateTimeFormat('en-GB', {
  timeZone: zone,
  hour: '2-digit',
  minute: '2-digit',
});
export const prayers = [
  'fajr',
  'sunrise',
  'dhuhr',
  'asr',
  'maghrib',
  'isha',
] as const;
type Prayer = (typeof prayers)[number];
type Times = Record<Prayer, string>;
type City = {
  id: string;
  nameLatn: string;
  nameCyrl: string;
  nameRu: string;
  lat: number;
  lng: number;
};

function normalize(value: string) {
  return value
    .toLowerCase()
    .trim()
    .replace(/[‘’ʻʼ'`]/g, '');
}

function validTimes(value: unknown): value is Times {
  if (typeof value !== 'object' || value === null) return false;
  const times = value as Record<string, unknown>;
  let previous = '';
  for (const key of prayers) {
    const time = times[key];
    if (
      typeof time !== 'string' ||
      !/^([01]\d|2[0-3]):[0-5]\d$/.test(time) ||
      time <= previous
    )
      return false;
    previous = time;
  }
  return true;
}

export async function prayerTimes(
  input: string,
  locale: Locale,
  now = new Date(),
) {
  const assets =
    process.env.PRAYER_DATA_DIR || resolve(__dirname, '../../mobile/assets');
  const cities = JSON.parse(
    await readFile(join(assets, 'cities.json'), 'utf8'),
  ) as City[];
  const terms = normalize(input || 'Tashkent');
  const found = cities.filter((city) =>
    [city.id, city.nameLatn, city.nameCyrl, city.nameRu].some(
      (name) => normalize(name) === terms,
    ),
  );
  if (found.length !== 1) return null;
  const [city] = found;
  const date = dateFormat.format(now);
  const [year, month, day] = date.split('-').map(Number);
  const name =
    city[
      locale === 'ru'
        ? 'nameRu'
        : locale === 'uz-Cyrl'
          ? 'nameCyrl'
          : 'nameLatn'
    ];
  if (/^[\w-]+$/.test(city.id)) {
    try {
      const timetable = JSON.parse(
        await readFile(
          join(assets, 'prayer_times', city.id, year + '.json'),
          'utf8',
        ),
      ) as Record<string, unknown>;
      const scheduled = timetable[date];
      if (validTimes(scheduled))
        return { name, date, scheduled, official: true };
    } catch (error) {
      if (
        !(error instanceof SyntaxError) &&
        (error as NodeJS.ErrnoException).code !== 'ENOENT'
      )
        throw error;
    }
  }
  const { CalculationMethod, Coordinates, Madhab, PrayerTimes } =
    await import('adhan');
  const params = CalculationMethod.MuslimWorldLeague();
  params.madhab = Madhab.Hanafi;
  // Adhan reads the host calendar fields for the supplied date.
  const calendarDate = new Date(year, month - 1, day, 12);
  const times = new PrayerTimes(
    new Coordinates(city.lat, city.lng),
    calendarDate,
    params,
  );
  const scheduled: Times = {
    fajr: timeFormat.format(times.fajr),
    sunrise: timeFormat.format(times.sunrise),
    dhuhr: timeFormat.format(times.dhuhr),
    asr: timeFormat.format(times.asr),
    maghrib: timeFormat.format(times.maghrib),
    isha: timeFormat.format(times.isha),
  };
  return { name, date, scheduled, official: false };
}
