import 'package:flutter_test/flutter_test.dart';
import 'package:mobile/features/prayer_focus/focus_settings.dart';
import 'package:mobile/features/prayer_focus/rakah_counter.dart';

void main() {
  test('validates private reminder routes and pause edges', () {
    final now = DateTime.utc(2026, 11, 30, 7);
    final pause = now.millisecondsSinceEpoch;
    expect(focusActiveAt(false, 0, now), isFalse);
    expect(
      focusActiveAt(true, pause, now.subtract(const Duration(milliseconds: 1))),
      isFalse,
    );
    expect(focusActiveAt(true, pause, now), isTrue);
    expect(parseFocusPayload(focusPayload(now, 'dhuhr')), (
      day: '2026-11-30',
      prayer: 'dhuhr',
    ));
    expect(parseFocusPayload('prayer-focus:2026-02-30:fajr'), isNull);
    expect(parseFocusPayload('prayer-focus:2026-11-30:sunrise'), isNull);
  });

  test(
    'uses stable complete posture transitions and supports manual correction',
    () {
      final counter = RakahCounter();
      var time = DateTime.utc(2026, 11, 30);
      bool stable(PrayerPosture posture) {
        time = time.add(const Duration(milliseconds: 150));
        expect(counter.observe(posture, time), isFalse);
        time = time.add(const Duration(milliseconds: 400));
        return counter.observe(posture, time);
      }

      for (final posture in [
        PrayerPosture.standing,
        PrayerPosture.bowing,
        PrayerPosture.standing,
        PrayerPosture.prostrating,
        PrayerPosture.sitting,
        PrayerPosture.prostrating,
      ]) {
        expect(stable(posture), isFalse);
      }
      expect(counter.count, 0);
      expect(stable(PrayerPosture.sitting), isTrue);
      expect(counter.count, 1);
      expect(
        counter.observe(
          PrayerPosture.sitting,
          time.add(const Duration(seconds: 1)),
        ),
        isFalse,
      );
      counter.adjust(-2);
      expect(counter.count, 0);
    },
  );

  test('distinguishes standing and bowing from local landmark geometry', () {
    const hip = (x: 100.0, y: 180.0);
    const knee = (x: 100.0, y: 250.0);
    const ankle = (x: 100.0, y: 300.0);
    expect(
      classifyPrayerPosture(
        nose: (x: 100.0, y: 60.0),
        shoulder: (x: 100.0, y: 100.0),
        hip: hip,
        knee: knee,
        ankle: ankle,
      ),
      PrayerPosture.standing,
    );
    expect(
      classifyPrayerPosture(
        nose: (x: 210.0, y: 184.0),
        shoulder: (x: 180.0, y: 180.0),
        hip: hip,
        knee: knee,
        ankle: ankle,
      ),
      PrayerPosture.bowing,
    );
  });
}
