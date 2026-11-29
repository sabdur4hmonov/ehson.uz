import 'package:flutter_test/flutter_test.dart';
import 'package:mobile/features/prayer/prayer_config.dart';
import 'package:mobile/features/qazo/worship_ledger.dart';

void main() {
  test('preserves missed prayer counts locally without going below zero', () {
    final ledger = const WorshipLedger()
        .adjustMissed('fajr', -1)
        .adjustMissed('isha', 3)
        .adjustMissed('fajr', 1)
        .adjustMissed('unrecognized', 1);
    expect(WorshipLedger.decode(ledger.toJson()).missed, {
      'fajr': 1,
      'isha': 3,
    });
  });

  test(
    'counts consecutive full days across a year and tolerates an incomplete today',
    () {
      final dates = [
        DateTime(2026, 12, 30),
        DateTime(2026, 12, 31),
        DateTime(2027, 1, 1),
      ];
      var ledger = const WorshipLedger();
      for (final date in dates.take(2)) {
        for (final prayer in prayerIds) {
          ledger = ledger.mark(date, prayer, true);
        }
      }
      ledger = ledger.mark(dates.last, 'isha', true);
      expect(WorshipLedger.decode(ledger.toJson()).streak(dates.last), 2);
      ledger = ledger.mark(dates[1], 'asr', false);
      expect(ledger.streak(dates.last), 0);
    },
  );
}
