import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:timezone/timezone.dart' as tz;

import '../../core/api.dart';
import '../../core/i18n.dart';
import '../../core/reminders.dart';
import '../../core/store.dart';
import '../prayer/prayer_config.dart';
import '../prayer/prayer_page.dart';
import 'ramadan_calendar.dart';

final ramadanSeasonProvider = FutureProvider<RamadanSeason?>((ref) async {
  final api = ref.watch(apiProvider);
  final box = ref.watch(settings);
  const key = 'ramadan-season';
  try {
    final reply = await api.get<Json>('/worship/ramadan', cacheable: false);
    final season = reply['season'];
    await box.put(key, season);
    return RamadanSeason.parse(season);
  } on DioException {
    return RamadanSeason.parse(box.get(key));
  }
});

final fastingDays = StateNotifierProvider<Setting<List<String>>, List<String>>(
  (ref) => Setting(
    ref.watch(settings),
    'ramadan-fasted',
    const <String>[],
    decode: (value) =>
        value is List ? value.whereType<String>().toList() : <String>[],
  ),
);

final ramadanAlerts = StateNotifierProvider<Setting<bool>, bool>(
  (ref) => Setting(ref.watch(settings), 'ramadan-reminders', false),
);

class RamadanPage extends ConsumerWidget {
  const RamadanPage({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final copy = Copy.of(context);
    return Scaffold(
      appBar: AppBar(title: Text(copy['ramadan'])),
      body: ref
          .watch(ramadanSeasonProvider)
          .when(
            loading: () => const Center(child: CircularProgressIndicator()),
            error: (_, _) => Center(child: Text(copy['error'])),
            data: (season) => season == null
                ? Center(child: Text(copy['ramadanUnconfigured']))
                : _RamadanSeasonView(season),
          ),
    );
  }
}

class _RamadanSeasonView extends ConsumerWidget {
  const _RamadanSeasonView(this.season);
  final RamadanSeason season;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final copy = Copy.of(context);
    final city = ref.watch(currentCity);
    final now = tz.TZDateTime.from(
      ref.watch(tick).valueOrNull ?? DateTime.now(),
      uzbekistan,
    );
    final nextDate = tz.TZDateTime(
      uzbekistan,
      now.year,
      now.month,
      now.day + 1,
    );
    final calendar = ref
        .watch(calendarProvider((city: city.id, year: now.year)))
        .valueOrNull;
    final nextCalendar = nextDate.year == now.year
        ? calendar
        : ref
              .watch(calendarProvider((city: city.id, year: nextDate.year)))
              .valueOrNull;
    final countdown = ramadanCountdown(
      season,
      city,
      now,
      calendar,
      nextCalendar,
    );
    final day = season.fastingDay(now);
    final passedToday = !now.isBefore(
      prayerSchedule(city, now, calendar)['maghrib']!,
    );
    final elapsed = (day - (passedToday ? 0 : 1)).clamp(0, season.days);
    final fasted = ref.watch(fastingDays).toSet();
    final dates = [
      for (var index = 1; index <= elapsed; index++) season.dateOf(index),
    ];
    final logged = dates
        .where((date) => fasted.contains(civilDateKey(date)))
        .length;
    final material = MaterialLocalizations.of(context);
    final campaign = season.fitrCampaignId;
    final fitrAmount = season.fitrAmountTiyin;
    return ListView(
      padding: const EdgeInsets.all(16),
      children: [
        Text(
          city.name(copy.tag),
          style: Theme.of(context).textTheme.titleLarge,
        ),
        if (day < 1)
          Text(
            '${copy['ramadanStart']} · ${material.formatMediumDate(season.dateOf(1))}',
          ),
        if (day > season.days) Text(copy['ramadanEnded']),
        if (countdown != null)
          Card(
            child: ListTile(
              title: Text(copy[countdown.label]),
              subtitle: Text(timeLabel(countdown.at)),
              trailing: Text(_remaining(countdown.at.difference(now))),
            ),
          ),
        SwitchListTile(
          title: Text(copy['ramadanAlerts']),
          subtitle: Text(copy['ramadanAlertsDetail']),
          value: ref.watch(ramadanAlerts),
          onChanged: (enabled) async {
            try {
              if (enabled && !await reminderPermission()) {
                if (context.mounted) {
                  ScaffoldMessenger.of(context).showSnackBar(
                    SnackBar(content: Text(copy['ramadanPermission'])),
                  );
                }
                return;
              }
              if (!context.mounted) return;
              await ref.read(ramadanAlerts.notifier).set(enabled);
              if (!context.mounted) return;
              await syncRamadanReminders(
                city,
                enabled ? season : null,
                ref.read(audible),
                copy,
              );
            } catch (_) {
              if (context.mounted) {
                ScaffoldMessenger.of(
                  context,
                ).showSnackBar(SnackBar(content: Text(copy['error'])));
              }
            }
          },
        ),
        if (season.contains(day) && campaign != null && fitrAmount != null)
          FilledButton(
            onPressed: () => context.push(
              '/campaign/$campaign/donate?fitr=${Uri.encodeQueryComponent(fitrAmount)}',
            ),
            child: Text('${copy['ramadanFitr']} · ${copy.money(fitrAmount)}'),
          ),
        const Divider(),
        Text(
          '${copy['ramadanTracker']} · $logged / ${season.days}',
          style: Theme.of(context).textTheme.titleMedium,
        ),
        for (final date in dates.reversed)
          CheckboxListTile(
            title: Text(material.formatMediumDate(date)),
            subtitle: Text(copy['ramadanFasted']),
            value: fasted.contains(civilDateKey(date)),
            onChanged: (checked) {
              final key = civilDateKey(date);
              final state = ref.read(fastingDays).toSet();
              if (checked == true) {
                state.add(key);
              } else {
                state.remove(key);
              }
              ref.read(fastingDays.notifier).set(state.toList());
            },
          ),
      ],
    );
  }

  String _remaining(Duration value) => [
    value.inHours,
    value.inMinutes % 60,
    value.inSeconds % 60,
  ].map((part) => part.toString().padLeft(2, '0')).join(':');
}
