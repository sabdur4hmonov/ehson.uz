import 'package:timezone/timezone.dart' as tz;

import '../prayer/prayer_config.dart';

class RamadanSeason {
  const RamadanSeason(
    this.first,
    this.days, {
    this.fitrCampaignId,
    this.fitrAmountTiyin,
  });

  final DateTime first;
  final int days;
  final String? fitrCampaignId;
  final String? fitrAmountTiyin;

  static RamadanSeason? parse(Object? payload) {
    if (payload is! Map) return null;
    final start = payload['startsOn'];
    final days = payload['days'];
    if (start is! String || (days != 29 && days != 30)) return null;
    final parsed = DateTime.tryParse('${start}T00:00:00Z');
    if (parsed == null || civilDateKey(parsed) != start) return null;
    final fitr = payload['fitr'];
    return RamadanSeason(
      parsed,
      days as int,
      fitrCampaignId: fitr is Map ? fitr['campaignId'] as String? : null,
      fitrAmountTiyin: fitr is Map ? fitr['amountTiyin'] as String? : null,
    );
  }

  int fastingDay(DateTime local) =>
      DateTime.utc(
        local.year,
        local.month,
        local.day,
      ).difference(first).inDays +
      1;

  tz.TZDateTime dateOf(int ordinal) => tz.TZDateTime(
    uzbekistan,
    first.year,
    first.month,
    first.day + ordinal - 1,
  );

  bool contains(int ordinal) => ordinal >= 1 && ordinal <= days;

  bool isEveningInLastTen(DateTime date) {
    final upcomingNight = fastingDay(date) + 1;
    return contains(upcomingNight) && upcomingNight > days - 10;
  }
}

String civilDateKey(DateTime date) =>
    '${date.year.toString().padLeft(4, '0')}-'
    '${date.month.toString().padLeft(2, '0')}-${date.day.toString().padLeft(2, '0')}';

({String label, tz.TZDateTime at})? ramadanCountdown(
  RamadanSeason season,
  City city,
  DateTime now,
  OfficialTimetable? today,
  OfficialTimetable? tomorrow,
) {
  final local = tz.TZDateTime.from(now, uzbekistan);
  final day = season.fastingDay(local);
  if (!season.contains(day)) return null;
  final schedule = prayerSchedule(city, local, today);
  final fajr = schedule['fajr']!;
  final maghrib = schedule['maghrib']!;
  if (fajr.isAfter(local)) return (label: 'ramadanSaharlik', at: fajr);
  if (maghrib.isAfter(local)) return (label: 'ramadanIftor', at: maghrib);
  if (day == season.days) return null;
  final nextDay = season.dateOf(day + 1);
  return (
    label: 'ramadanSaharlik',
    at: prayerSchedule(city, nextDay, tomorrow)['fajr']!,
  );
}
