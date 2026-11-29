import 'dart:io';

import 'package:mobile/features/prayer/prayer_times.dart';
import 'package:timezone/data/latest.dart' as tzdata;
import 'package:timezone/timezone.dart' as tz;

void main(List<String> args) {
  if (args.length != 2) {
    stderr.writeln(
      'Usage: dart run tool/compare_prayer_times.dart <cityId> <dataset.json>',
    );
    exitCode = 64;
    return;
  }
  tzdata.initializeTimeZones();
  final cities = parseCities(File('assets/cities.json').readAsStringSync());
  final matches = cities.where((city) => city.id == args[0]);
  if (matches.isEmpty) {
    stderr.writeln('Unknown city ID: ${args[0]}');
    exitCode = 64;
    return;
  }
  final official = parseTimetable(File(args[1]).readAsStringSync());
  stdout.writeln(['date', ...timetableIds].join(','));
  final days = official.days.keys.toList()..sort();
  for (final key in days) {
    final day = DateTime.parse(key);
    final date = tz.TZDateTime(uzbekistan, day.year, day.month, day.day);
    final calculated = prayerSchedule(matches.first, date);
    final reference = prayerSchedule(matches.first, date, official);
    stdout.writeln(
      [
        key,
        for (final prayer in timetableIds)
          calculated[prayer]!.difference(reference[prayer]!).inMinutes,
      ].join(','),
    );
  }
}
