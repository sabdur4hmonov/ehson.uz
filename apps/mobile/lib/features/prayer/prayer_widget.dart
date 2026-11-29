import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart';
import 'package:timezone/timezone.dart' as tz;

import '../../core/i18n.dart';
import 'prayer_config.dart';

const _widget = MethodChannel('uz.ehson.mobile/prayer_widget');
int _pending = 0;

Future<void> publishPrayerWidget(City city, Copy copy) async {
  if (kIsWeb || defaultTargetPlatform != TargetPlatform.android) return;
  final request = ++_pending;
  try {
    if (await _widget.invokeMethod<bool>('supported') != true) return;
    final now = tz.TZDateTime.now(uzbekistan);
    final prayers = <Map<String, Object>>[];
    final calendars = <int, OfficialTimetable>{};
    for (var offset = 0; offset < 8; offset++) {
      final date = tz.TZDateTime(
        uzbekistan,
        now.year,
        now.month,
        now.day + offset,
      );
      final calendar = calendars[date.year] ??= await loadTimetable(
        city.id,
        date.year,
      );
      final times = prayerSchedule(city, date, calendar);
      for (final prayer in prayerIds) {
        final at = times[prayer]!;
        if (!at.isAfter(now)) continue;
        prayers.add({
          'prayer': copy[prayer],
          'time': timeLabel(at),
          'at': at.millisecondsSinceEpoch,
        });
      }
    }
    if (request != _pending) return;
    await _widget.invokeMethod<void>('publish', {
      'city': city.name(copy.tag),
      'label': copy['next'],
      'empty': copy['prayerWidgetEmpty'],
      'prayers': prayers,
    });
  } on MissingPluginException {
    // The widget channel is available only in the Android app host.
  } on PlatformException {
    // The Flutter prayer calendar remains usable if a launcher rejects updates.
  }
}
