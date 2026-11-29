import 'dart:io';

import 'package:adhan/adhan.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mobile/features/prayer/prayer_config.dart';
import 'package:timezone/data/latest.dart' as tz;

void main() {
  setUpAll(tz.initializeTimeZones);
  test(
    'the city catalog covers 14 regions with unique multilingual places',
    () {
      final cities = parseCities(File('assets/cities.json').readAsStringSync());
      expect(cities.map((city) => city.id).toSet().length, cities.length);
      expect(cities.map((city) => city.region).toSet().length, 14);
      expect(cities.length, greaterThan(14));
      for (final city in cities) {
        expect(city.lat, inInclusiveRange(37, 46));
        expect(city.lng, inInclusiveRange(55, 74));
        for (final tag in ['uz-Latn', 'uz-Cyrl', 'ru']) {
          expect(city.name(tag), isNotEmpty);
        }
      }
    },
  );
  test('Hanafi config yields five prayers and sunrise, in order', () {
    expect(prayerParameters().madhab, Madhab.hanafi);
    final day = DateTime.utc(2026, 11, 26, 9);
    final times = prayerSchedule(fallbackCity, day);
    expect(times.keys, timetableIds);
    expect(times.values.toList()..sort(), times.values.toList());
    expect(times['fajr']!.timeZoneOffset.inHours, 5);
    final next = nextPrayer(
      fallbackCity,
      times['isha']!.add(const Duration(minutes: 1)),
    );
    expect(next.key, 'fajr');
    expect(next.value.day, 27);
  });
  test('approved calendar overrides the listed day and falls back by date', () {
    final optional = parseTimetable(
      File('test/fixtures/prayer_times/Tashkent/2099.json').readAsStringSync(),
    );
    final day = DateTime.utc(2098, 12, 31, 19);
    final times = prayerSchedule(fallbackCity, day, optional);
    expect(times['sunrise']!.minute, 2);
    expect(nextPrayer(fallbackCity, times['fajr']!, optional).key, 'dhuhr');
    final tomorrow = day.add(const Duration(days: 1));
    expect(
      prayerSchedule(fallbackCity, tomorrow, optional),
      prayerSchedule(fallbackCity, tomorrow),
    );
    expect(() => parseTimetable('{"2099-02-30": {}}'), throwsFormatException);
  });
}
