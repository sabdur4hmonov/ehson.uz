import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/store.dart';
import '../prayer/prayer_config.dart';

final focusEnabled = StateNotifierProvider<Setting<bool>, bool>(
  (ref) => Setting(ref.watch(settings), 'prayer-focus-enabled', false),
);

final focusPauseUntil = StateNotifierProvider<Setting<int>, int>(
  (ref) => Setting(ref.watch(settings), 'prayer-focus-pause-until', 0),
);

final focusFullScreen = StateNotifierProvider<Setting<bool>, bool>(
  (ref) => Setting(ref.watch(settings), 'prayer-focus-full-screen', false),
);

final focusBlockedPackages =
    StateNotifierProvider<Setting<List<String>>, List<String>>(
      (ref) => Setting(
        ref.watch(settings),
        'prayer-focus-blocked-packages',
        const <String>[],
        decode: (value) =>
            value is List ? value.whereType<String>().toList() : <String>[],
      ),
    );

bool focusActiveAt(bool enabled, int pauseUntil, DateTime at) =>
    enabled && at.millisecondsSinceEpoch >= pauseUntil;

String focusPayload(DateTime date, String prayer) =>
    'prayer-focus:${DateTime.utc(date.year, date.month, date.day).toIso8601String().split('T').first}:$prayer';

({String day, String prayer})? parseFocusPayload(String? payload) {
  final parts = payload?.split(':');
  if (parts == null ||
      parts.length != 3 ||
      parts.first != 'prayer-focus' ||
      !prayerIds.contains(parts[2])) {
    return null;
  }
  final day = parts[1];
  if (!RegExp(r'^\d{4}-\d{2}-\d{2}$').hasMatch(day)) return null;
  final date = DateTime.tryParse('${day}T00:00:00Z');
  if (date == null || !date.toIso8601String().startsWith(day)) return null;
  return (day: day, prayer: parts[2]);
}
