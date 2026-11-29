import '../prayer/prayer_config.dart';

class WorshipLedger {
  const WorshipLedger({this.missed = const {}, this.daily = const {}});
  static const maxMissed = 999999;

  final Map<String, int> missed;
  final Map<String, Set<String>> daily;

  factory WorshipLedger.decode(Object? value) {
    if (value is! Map) return const WorshipLedger();
    final counts = value['missed'];
    final history = value['daily'];
    return WorshipLedger(
      missed: {
        if (counts is Map)
          for (final prayer in prayerIds)
            if (counts[prayer] case final int count when count > 0)
              prayer: count.clamp(0, maxMissed),
      },
      daily: {
        if (history is Map)
          for (final MapEntry(:key, :value) in history.entries)
            if (key is String &&
                value is List &&
                DateTime.tryParse(key) != null)
              key: value.whereType<String>().where(prayerIds.contains).toSet(),
      },
    );
  }

  WorshipLedger adjustMissed(String prayer, int change) {
    if (!prayerIds.contains(prayer)) return this;
    final next = ((missed[prayer] ?? 0) + change).clamp(0, maxMissed);
    return WorshipLedger(missed: {...missed, prayer: next}, daily: daily);
  }

  Set<String> completedOn(DateTime date) =>
      daily[worshipDateKey(date)] ?? const {};

  WorshipLedger mark(DateTime date, String prayer, bool completed) {
    if (!prayerIds.contains(prayer)) return this;
    final id = worshipDateKey(date);
    final prayers = {...completedOn(date)};
    if (completed) {
      prayers.add(prayer);
    } else {
      prayers.remove(prayer);
    }
    final updated = {...daily};
    if (prayers.isEmpty) {
      updated.remove(id);
    } else {
      updated[id] = prayers;
    }
    return WorshipLedger(missed: missed, daily: updated);
  }

  int streak(DateTime localDate) {
    var day = DateTime.utc(localDate.year, localDate.month, localDate.day);
    const oneDay = Duration(days: 1);
    if (!completedOn(day).containsAll(prayerIds)) day = day.subtract(oneDay);
    var length = 0;
    while (completedOn(day).containsAll(prayerIds)) {
      length++;
      day = day.subtract(oneDay);
    }
    return length;
  }

  Map<String, Object> toJson() => {
    'missed': missed,
    'daily': {
      for (final entry in daily.entries) entry.key: entry.value.toList(),
    },
  };
}

String worshipDateKey(DateTime date) => DateTime.utc(
  date.year,
  date.month,
  date.day,
).toIso8601String().split('T').first;
