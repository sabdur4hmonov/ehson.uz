import 'dart:convert';

import 'package:adhan/adhan.dart';
import 'package:timezone/timezone.dart' as tz;

class City {
  const City(
    this.id,
    this.lat,
    this.lng, {
    this.region = '',
    this.nameLatn = '',
    this.nameCyrl = '',
    this.nameRu = '',
  });
  final String id;
  final double lat;
  final double lng;
  final String region;
  final String nameLatn;
  final String nameCyrl;
  final String nameRu;
  Coordinates get coordinates => Coordinates(lat, lng);

  String name(String locale) => switch (locale) {
    'ru' => nameRu,
    'uz-Cyrl' => nameCyrl,
    _ => nameLatn,
  };
}

const fallbackCity = City(
  'Tashkent',
  41.2995,
  69.2401,
  region: 'regionTashkentCity',
  nameLatn: 'Toshkent',
  nameCyrl: 'Тошкент',
  nameRu: 'Ташкент',
);
const prayerIds = ['fajr', 'dhuhr', 'asr', 'maghrib', 'isha'];
const timetableIds = ['fajr', 'sunrise', 'dhuhr', 'asr', 'maghrib', 'isha'];

List<City> parseCities(String source) => (jsonDecode(source) as List)
    .cast<Map<String, dynamic>>()
    .map(
      (city) => City(
        city['id'] as String,
        (city['lat'] as num).toDouble(),
        (city['lng'] as num).toDouble(),
        region: city['region'] as String,
        nameLatn: city['nameLatn'] as String,
        nameCyrl: city['nameCyrl'] as String,
        nameRu: city['nameRu'] as String,
      ),
    )
    .toList(growable: false);

tz.Location get uzbekistan => tz.getLocation('Asia/Tashkent');

typedef Calibration = ({
  double fajrAngle,
  double ishaAngle,
  Map<String, int> adjustments,
});

// Fill with city-specific adjustments after calibration against approved data.
const calibrationByCity = <String, Calibration>{};

CalculationParameters prayerParameters([String cityId = '']) {
  final parameters = CalculationMethod.muslim_world_league.getParameters()
    ..madhab = Madhab.hanafi;
  final calibration = calibrationByCity[cityId];
  if (calibration == null) return parameters;
  final offsets = calibration.adjustments;
  return parameters
    ..fajrAngle = calibration.fajrAngle
    ..ishaAngle = calibration.ishaAngle
    ..adjustments = PrayerAdjustments(
      fajr: offsets['fajr'] ?? 0,
      sunrise: offsets['sunrise'] ?? 0,
      dhuhr: offsets['dhuhr'] ?? 0,
      asr: offsets['asr'] ?? 0,
      maghrib: offsets['maghrib'] ?? 0,
      isha: offsets['isha'] ?? 0,
    );
}

String timetableDate(DateTime date) =>
    '${date.year.toString().padLeft(4, '0')}-'
    '${date.month.toString().padLeft(2, '0')}-'
    '${date.day.toString().padLeft(2, '0')}';

class OfficialTimetable {
  const OfficialTimetable(this.days);
  final Map<String, Map<String, int>> days;

  bool contains(DateTime date) =>
      days.containsKey(timetableDate(tz.TZDateTime.from(date, uzbekistan)));
}

OfficialTimetable parseTimetable(String source) {
  final decoded = jsonDecode(source);
  if (decoded is! Map<String, dynamic>) {
    throw const FormatException('Expected dated timetable rows');
  }
  final days = <String, Map<String, int>>{};
  final timePattern = RegExp(r'^([01][0-9]|2[0-3]):([0-5][0-9])$');
  for (final entry in decoded.entries) {
    final date = DateTime.tryParse(entry.key);
    final row = entry.value;
    if (date == null || timetableDate(date) != entry.key || row is! Map) {
      throw FormatException('Invalid timetable date: ${entry.key}');
    }
    final minutes = <String, int>{};
    var previous = -1;
    for (final event in timetableIds) {
      final time = row[event];
      final match = time is String ? timePattern.firstMatch(time) : null;
      if (match == null) throw FormatException('Invalid $event: ${entry.key}');
      final minute = int.parse(match[1]!) * 60 + int.parse(match[2]!);
      if (minute <= previous) {
        throw FormatException('Unordered timetable times: ${entry.key}');
      }
      previous = minute;
      minutes[event] = minute;
    }
    days[entry.key] = Map.unmodifiable(minutes);
  }
  return OfficialTimetable(Map.unmodifiable(days));
}

Map<String, tz.TZDateTime> prayerSchedule(
  City city,
  DateTime date, [
  OfficialTimetable? official,
]) {
  final local = tz.TZDateTime.from(date, uzbekistan);
  final row = official?.days[timetableDate(local)];
  if (row != null) {
    return {
      for (final entry in row.entries)
        entry.key: tz.TZDateTime(
          uzbekistan,
          local.year,
          local.month,
          local.day,
          entry.value ~/ 60,
          entry.value % 60,
        ),
    };
  }
  final times = PrayerTimes(
    city.coordinates,
    DateComponents.from(local),
    prayerParameters(city.id),
  );
  final prayers = [
    times.fajr,
    times.sunrise,
    times.dhuhr,
    times.asr,
    times.maghrib,
    times.isha,
  ];
  return {
    for (var i = 0; i < prayers.length; i++)
      timetableIds[i]: tz.TZDateTime.from(prayers[i], uzbekistan),
  };
}

MapEntry<String, tz.TZDateTime> nextPrayer(
  City city,
  DateTime now, [
  OfficialTimetable? official,
]) {
  final local = tz.TZDateTime.from(now, uzbekistan);
  final today = prayerSchedule(city, local, official);
  for (final prayer in prayerIds) {
    final time = today[prayer]!;
    if (time.isAfter(now)) return MapEntry(prayer, time);
  }
  final tomorrow = tz.TZDateTime(
    uzbekistan,
    local.year,
    local.month,
    local.day + 1,
  );
  return MapEntry('fajr', prayerSchedule(city, tomorrow, official)['fajr']!);
}

City nearestCity(
  List<City> cities,
  double lat,
  double lng,
  double Function(City, double, double) distance,
) {
  return cities.reduce(
    (first, second) => distance(first, lat, lng) <= distance(second, lat, lng)
        ? first
        : second,
  );
}
