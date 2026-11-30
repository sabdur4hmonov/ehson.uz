import 'dart:math' as math;

import 'package:adhan/adhan.dart';
import 'package:flutter/material.dart';
import 'package:flutter_compass/flutter_compass.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:geolocator/geolocator.dart';
import 'package:go_router/go_router.dart';
import 'package:timezone/timezone.dart' as tz;

import '../../core/i18n.dart';
import '../../core/reminders.dart';
import '../../core/store.dart';
import '../prayer_focus/focus_settings.dart';
import 'prayer_config.dart';

final currentCity = Provider<City>((ref) {
  final city = ref.watch(selectedCity);
  final cities = ref.watch(citiesProvider).valueOrNull ?? [fallbackCity];
  return cities.firstWhere(
    (item) => item.id == city,
    orElse: () => fallbackCity,
  );
});

final tick = StreamProvider<DateTime>((ref) async* {
  yield DateTime.now();
  yield* Stream.periodic(const Duration(seconds: 1), (_) => DateTime.now());
});

final prayerAlerts = StateNotifierProvider<Setting<List<String>>, List<String>>(
  (ref) {
    return Setting(
      ref.watch(settings),
      'prayers',
      const <String>[],
      decode: (value) =>
          value is List ? value.whereType<String>().toList() : <String>[],
    );
  },
);

final audible = StateNotifierProvider<Setting<bool>, bool>(
  (ref) => Setting(ref.watch(settings), 'sound', true),
);

class PrayerPage extends ConsumerWidget {
  const PrayerPage({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final copy = Copy.of(context);
    return ListView(
      padding: const EdgeInsets.all(20),
      children: [
        const CityPicker(),
        const SizedBox(height: 16),
        const PrayerCard(),
        const SizedBox(height: 12),
        ListTile(
          leading: const Icon(Icons.explore_outlined),
          title: Text(copy['qibla']),
          onTap: () => context.push('/qibla'),
        ),
        ListTile(
          leading: const Icon(Icons.notifications_none),
          title: Text(copy['notify']),
          onTap: () => context.push('/reminders'),
        ),
        ListTile(
          leading: const Icon(Icons.nights_stay_outlined),
          title: Text(copy['ramadan']),
          onTap: () => context.push('/ramadan'),
        ),
        ListTile(
          leading: const Icon(Icons.fact_check_outlined),
          title: Text(copy['qazo']),
          onTap: () => context.push('/qazo'),
        ),
        ListTile(
          leading: const Icon(Icons.do_not_disturb_on_outlined),
          title: Text(copy['focusTitle']),
          onTap: () => context.push('/prayer-focus'),
        ),
      ],
    );
  }
}

class PrayerCard extends ConsumerWidget {
  const PrayerCard({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final copy = Copy.of(context);
    final city = ref.watch(currentCity);
    final now = ref.watch(tick).valueOrNull ?? DateTime.now();
    final calendar = ref
        .watch(
          calendarProvider((
            city: city.id,
            year: tz.TZDateTime.from(now, uzbekistan).year,
          )),
        )
        .valueOrNull;
    final next = nextPrayer(city, now, calendar);
    final remaining = next.value.difference(now);
    final countdown = [
      remaining.inHours,
      remaining.inMinutes % 60,
      remaining.inSeconds % 60,
    ].map((part) => part.toString().padLeft(2, '0')).join(':');
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Card(
          color: Theme.of(context).colorScheme.primaryContainer,
          child: Padding(
            padding: const EdgeInsets.all(20),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text('${copy['next']} · ${city.name(copy.tag)}'),
                Text(
                  '${copy[next.key]}  ${timeLabel(next.value)}',
                  style: Theme.of(context).textTheme.headlineSmall,
                ),
                Text(
                  countdown,
                  semanticsLabel: '${copy['next']} ${timeLabel(next.value)}',
                ),
              ],
            ),
          ),
        ),
        const SizedBox(height: 12),
        Text(copy['timeToday'], style: Theme.of(context).textTheme.titleLarge),
        for (final entry in prayerSchedule(city, now, calendar).entries)
          ListTile(
            dense: true,
            title: Text(copy[entry.key]),
            trailing: Text(timeLabel(entry.value)),
          ),
        Text(
          copy[calendar?.contains(now) == true
              ? 'officialTimetable'
              : 'estimate'],
        ),
      ],
    );
  }
}

class CityPicker extends ConsumerWidget {
  const CityPicker({super.key});

  Future<City?> search(BuildContext context, List<City> cities, Copy copy) {
    var query = '';
    String normalize(String value) =>
        value.toLowerCase().replaceAll(RegExp("[‘’ʻʼ'\u0060]"), '');
    return showModalBottomSheet<City>(
      context: context,
      isScrollControlled: true,
      useSafeArea: true,
      builder: (context) => StatefulBuilder(
        builder: (context, setState) {
          final groups = <String, List<City>>{};
          final text = normalize(query.trim());
          for (final city in cities) {
            final label = copy[city.region];
            if ([
              city.nameLatn,
              city.nameCyrl,
              city.nameRu,
              label,
            ].any((name) => normalize(name).contains(text))) {
              (groups[label] ??= []).add(city);
            }
          }
          final regions = groups.keys.toList()..sort();
          return Padding(
            padding: EdgeInsets.only(
              bottom: MediaQuery.viewInsetsOf(context).bottom,
            ),
            child: SizedBox(
              height: MediaQuery.sizeOf(context).height * 0.70,
              child: Column(
                children: [
                  Padding(
                    padding: const EdgeInsets.all(16),
                    child: TextField(
                      decoration: InputDecoration(
                        labelText: copy['citySearch'],
                        prefixIcon: const Icon(Icons.search),
                      ),
                      onChanged: (value) => setState(() => query = value),
                    ),
                  ),
                  Expanded(
                    child: ListView(
                      children: [
                        for (final region in regions) ...[
                          ListTile(
                            dense: true,
                            title: Text(
                              region,
                              style: Theme.of(context).textTheme.titleSmall,
                            ),
                          ),
                          for (final city
                              in groups[region]!..sort(
                                (a, b) => a
                                    .name(copy.tag)
                                    .compareTo(b.name(copy.tag)),
                              ))
                            ListTile(
                              title: Text(city.name(copy.tag)),
                              onTap: () => Navigator.pop(context, city),
                            ),
                        ],
                      ],
                    ),
                  ),
                ],
              ),
            ),
          );
        },
      ),
    );
  }

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final copy = Copy.of(context);
    final cities = ref.watch(citiesProvider).valueOrNull ?? [fallbackCity];
    final selected = ref.watch(currentCity);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        OutlinedButton.icon(
          icon: const Icon(Icons.location_city),
          label: Text('${copy['city']} · ${selected.name(copy.tag)}'),
          onPressed: () async {
            final city = await search(context, cities, copy);
            if (city == null || !context.mounted) return;
            await ref.read(selectedCity.notifier).set(city.id);
            if (context.mounted) await refreshPrayers(context, ref);
          },
        ),
        OutlinedButton.icon(
          icon: const Icon(Icons.my_location),
          label: Text(copy['detect']),
          onPressed: () async {
            try {
              var permission = await Geolocator.checkPermission();
              if (permission == LocationPermission.denied) {
                permission = await Geolocator.requestPermission();
              }
              if (permission == LocationPermission.denied ||
                  permission == LocationPermission.deniedForever) {
                throw StateError('location');
              }
              final position = await Geolocator.getCurrentPosition(
                locationSettings: const LocationSettings(
                  timeLimit: Duration(seconds: 12),
                ),
              );
              final city = nearestCity(
                cities,
                position.latitude,
                position.longitude,
                (city, lat, lng) =>
                    Geolocator.distanceBetween(lat, lng, city.lat, city.lng),
              );
              await ref.read(selectedCity.notifier).set(city.id);
              if (context.mounted) await refreshPrayers(context, ref);
            } catch (_) {
              if (context.mounted) {
                ScaffoldMessenger.of(context).showSnackBar(
                  SnackBar(content: Text(copy['locationUnavailable'])),
                );
              }
            }
          },
        ),
      ],
    );
  }
}

Future<void> refreshPrayers(BuildContext context, WidgetRef ref) async {
  final copy = Copy.of(context);
  final enabled = ref.read(prayerAlerts).toSet();
  try {
    await syncPrayerReminders(
      ref.read(currentCity),
      enabled,
      ref.read(audible),
      copy,
      focus: ref.read(focusEnabled),
      pauseUntil: ref.read(focusPauseUntil),
      fullScreen: ref.read(focusFullScreen),
    );
  } catch (_) {
    if (context.mounted) {
      ScaffoldMessenger.of(
        context,
      ).showSnackBar(SnackBar(content: Text(copy['error'])));
    }
  }
}

class RemindersPage extends ConsumerWidget {
  const RemindersPage({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final copy = Copy.of(context);
    final enabled = ref.watch(prayerAlerts);
    final sound = ref.watch(audible);
    return Scaffold(
      appBar: AppBar(title: Text(copy['notify'])),
      body: ListView(
        children: [
          for (final prayer in prayerIds)
            SwitchListTile(
              title: Text(copy[prayer]),
              value: enabled.contains(prayer),
              onChanged: (enabledNow) async {
                if (enabledNow && !await reminderPermission()) return;
                await ref
                    .read(prayerAlerts.notifier)
                    .set(
                      enabledNow
                          ? [...enabled, prayer]
                          : enabled.where((item) => item != prayer).toList(),
                    );
                if (context.mounted) await refreshPrayers(context, ref);
              },
            ),
          SwitchListTile(
            title: Text(copy['sound']),
            subtitle: Text(copy[sound ? 'deviceSound' : 'silent']),
            value: sound,
            onChanged: (value) async {
              await ref.read(audible.notifier).set(value);
              if (context.mounted) await refreshPrayers(context, ref);
              final minutes = ref.read(settings).get('dhikrMinutes') as int?;
              if (minutes != null) {
                await syncDhikrReminder(minutes, value, copy);
              }
            },
          ),
        ],
      ),
    );
  }
}

class QiblaPage extends ConsumerWidget {
  const QiblaPage({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final copy = Copy.of(context);
    final degrees = Qibla(ref.watch(currentCity).coordinates).direction;
    return Scaffold(
      appBar: AppBar(title: Text(copy['qibla'])),
      body: Center(
        child: StreamBuilder<CompassEvent>(
          stream: FlutterCompass.events,
          builder: (context, snapshot) {
            final heading = snapshot.data?.heading;
            return Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                Transform.rotate(
                  angle: (degrees - (heading ?? 0)) * math.pi / 180,
                  child: Icon(
                    Icons.navigation,
                    size: 120,
                    semanticLabel: copy['qibla'],
                  ),
                ),
                Text('${degrees.round()}°'),
                if (heading == null) Text(copy['sensor']),
              ],
            );
          },
        ),
      ),
    );
  }
}
