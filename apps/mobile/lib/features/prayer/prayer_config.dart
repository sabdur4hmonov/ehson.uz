import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import 'prayer_times.dart';

export 'prayer_times.dart';

final citiesProvider = FutureProvider<List<City>>((ref) async {
  return parseCities(await rootBundle.loadString('assets/cities.json'));
});

final calendarProvider = FutureProvider.autoDispose
    .family<OfficialTimetable, ({String city, int year})>(
      (ref, args) => loadTimetable(args.city, args.year),
    );

Future<OfficialTimetable> loadTimetable(String cityId, int year) async {
  final manifest = await AssetManifest.loadFromAssetBundle(rootBundle);
  final assets = manifest.listAssets().toSet();
  final days = <String, Map<String, int>>{};
  for (final requestedYear in [year, year + 1]) {
    final path = 'assets/prayer_times/$cityId/$requestedYear.json';
    if (assets.contains(path)) {
      try {
        days.addAll(parseTimetable(await rootBundle.loadString(path)).days);
      } on FormatException {
        // Use calculated times if a bundled timetable could not be read.
      }
    }
  }
  return OfficialTimetable(days);
}
