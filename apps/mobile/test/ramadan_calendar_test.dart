import 'package:flutter_test/flutter_test.dart';
import 'package:mobile/features/prayer/prayer_config.dart';
import 'package:mobile/features/ramadan/ramadan_calendar.dart';
import 'package:timezone/data/latest.dart' as tz;

void main() {
  setUpAll(tz.initializeTimeZones);

  test('validates civil dates and calculates the final ten Ramadan nights', () {
    expect(RamadanSeason.parse({'startsOn': '2026-02-30', 'days': 29}), isNull);
    expect(RamadanSeason.parse({'startsOn': '2026-12-30', 'days': 31}), isNull);
    final season = RamadanSeason.parse({'startsOn': '2026-12-30', 'days': 29})!;
    expect(civilDateKey(season.dateOf(3)), '2027-01-01');
    expect(season.fastingDay(season.dateOf(3)), 3);
    expect(season.isEveningInLastTen(season.dateOf(18)), isFalse);
    expect(season.isEveningInLastTen(season.dateOf(19)), isTrue);
    expect(season.isEveningInLastTen(season.dateOf(29)), isFalse);
  });

  test('counts down to suhoor, iftar or the next morning in Tashkent', () {
    final season = RamadanSeason(DateTime.utc(2026, 12, 30), 30);
    final day = season.dateOf(2);
    final times = prayerSchedule(fallbackCity, day, null);
    final fajr = times['fajr']!;
    final maghrib = times['maghrib']!;
    final early = ramadanCountdown(
      season,
      fallbackCity,
      fajr.subtract(const Duration(minutes: 10)),
      null,
      null,
    );
    expect(early, (label: 'ramadanSaharlik', at: fajr));
    expect(ramadanCountdown(season, fallbackCity, fajr, null, null), (
      label: 'ramadanIftor',
      at: maghrib,
    ));
    final next = ramadanCountdown(season, fallbackCity, maghrib, null, null);
    expect(next?.label, 'ramadanSaharlik');
    expect(civilDateKey(next!.at), '2027-01-01');
  });
}
