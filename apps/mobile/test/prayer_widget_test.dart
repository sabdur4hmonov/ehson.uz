import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mobile/core/i18n.dart';
import 'package:mobile/features/prayer/prayer_config.dart';
import 'package:mobile/features/prayer/prayer_widget.dart';
import 'package:timezone/data/latest.dart' as tz;

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  const channel = MethodChannel('uz.ehson.mobile/prayer_widget');
  setUpAll(tz.initializeTimeZones);

  test(
    'publishes the five upcoming prayers to the Android home widget',
    () async {
      debugDefaultTargetPlatformOverride = TargetPlatform.android;
      final messenger =
          TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger;
      Map<Object?, Object?>? payload;
      messenger.setMockMethodCallHandler(channel, (call) async {
        if (call.method == 'supported') return true;
        expect(call.method, 'publish');
        payload = call.arguments as Map<Object?, Object?>;
        return null;
      });
      addTearDown(() {
        debugDefaultTargetPlatformOverride = null;
        messenger.setMockMethodCallHandler(channel, null);
      });
      const copy = Copy({
        'next': 'Следующий намаз',
        'prayerWidgetEmpty': 'Откройте приложение',
      }, 'ru');
      final before = DateTime.now().millisecondsSinceEpoch;
      await publishPrayerWidget(fallbackCity, copy);
      final times = (payload!['prayers'] as List<Object?>)
          .cast<Map<Object?, Object?>>();
      final timestamps = times.map((item) => item['at'] as int).toList();
      expect(payload!['city'], fallbackCity.name('ru'));
      expect(payload!['label'], 'Следующий намаз');
      expect(timestamps.first, greaterThan(before));
      expect(timestamps, orderedEquals([...timestamps]..sort()));
      expect(times.map((item) => item['prayer']).toSet(), prayerIds.toSet());
      expect(times.length, inInclusiveRange(35, 40));
    },
  );
}
