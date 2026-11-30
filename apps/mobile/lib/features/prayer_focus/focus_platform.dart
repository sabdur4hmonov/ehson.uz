import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:timezone/timezone.dart' as tz;

import '../../core/i18n.dart';
import '../prayer/prayer_config.dart';
import '../qazo/worship_ledger.dart';
import 'focus_settings.dart';

const focusPlatform = MethodChannel('uz.ehson.mobile/prayer_focus');
int _revision = 0;

Future<String?> readPendingFocus() async {
  if (kIsWeb || defaultTargetPlatform != TargetPlatform.android) return null;
  try {
    return await focusPlatform.invokeMethod<String>('pending');
  } on MissingPluginException {
    return null;
  } on PlatformException {
    return null;
  }
}

Future<void> publishFocusSettings(
  City city,
  Copy copy, {
  required bool enabled,
  required int pauseUntil,
  required List<String> selection,
  required WorshipLedger ledger,
}) async {
  if (kIsWeb || defaultTargetPlatform != TargetPlatform.android) return;
  final revision = ++_revision;
  try {
    if (await focusPlatform.invokeMethod<bool>('blockingAvailable') != true) {
      return;
    }
    final windows = <Map<String, Object>>[];
    if (enabled && selection.isNotEmpty) {
      final now = tz.TZDateTime.now(uzbekistan);
      final calendars = <int, OfficialTimetable>{};
      for (var offset = -1; offset < 4; offset++) {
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
        final schedule = prayerSchedule(city, date, calendar);
        final completed = ledger.completedOn(date);
        for (final prayer in prayerIds) {
          if (completed.contains(prayer)) continue;
          final at = schedule[prayer]!;
          final end = at.add(const Duration(minutes: 45));
          if (!end.isAfter(now) || !focusActiveAt(enabled, pauseUntil, at)) {
            continue;
          }
          windows.add({
            'at': at.millisecondsSinceEpoch,
            'end': end.millisecondsSinceEpoch,
            'payload': focusPayload(date, prayer),
            'prayer': copy[prayer],
          });
        }
      }
    }
    if (revision != _revision) return;
    await focusPlatform.invokeMethod<void>('publish', {
      'apps': enabled ? selection : const <String>[],
      'windows': windows,
      'title': copy['focusPrompt'],
      'open': copy['focusOpen'],
      'skip': copy['focusSkip'],
    });
  } on MissingPluginException {
    // Platform blocking is available only in the Android preview app host.
  } on PlatformException {
    // Settings and in-app reminders remain available independently.
  }
}

final _installedApps =
    FutureProvider.autoDispose<List<({String id, String name})>>((ref) async {
      if (kIsWeb || defaultTargetPlatform != TargetPlatform.android) return [];
      try {
        final choices = await focusPlatform
            .invokeListMethod<Map<Object?, Object?>>('choices');
        return [
          for (final item in choices ?? const <Map<Object?, Object?>>[])
            (id: item['id'] as String, name: item['name'] as String),
        ];
      } on MissingPluginException {
        return [];
      }
    });

class FocusPlatformOptions extends ConsumerWidget {
  const FocusPlatformOptions({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final copy = Copy.of(context);
    if (defaultTargetPlatform == TargetPlatform.iOS) {
      return ListTile(
        title: Text(copy['focusScreenTime']),
        subtitle: Text(copy['focusScreenTimePending']),
      );
    }
    if (defaultTargetPlatform != TargetPlatform.android ||
        !ref.watch(focusEnabled)) {
      return const SizedBox.shrink();
    }
    final selection = ref.watch(focusBlockedPackages).toSet();
    return ref
        .watch(_installedApps)
        .when(
          loading: () => const LinearProgressIndicator(),
          error: (_, _) => Text(copy['error']),
          data: (choices) => choices.isEmpty
              ? Text(copy['focusBlockPreview'])
              : ExpansionTile(
                  title: Text(copy['focusBlock']),
                  children: [
                    Padding(
                      padding: const EdgeInsets.all(12),
                      child: Text(copy['focusBlockPrivacy']),
                    ),
                    OutlinedButton(
                      child: Text(copy['focusAllow']),
                      onPressed: () async {
                        final consent = await showDialog<bool>(
                          context: context,
                          builder: (dialog) => AlertDialog(
                            title: Text(copy['focusAllow']),
                            content: Text(copy['focusBlockPrivacy']),
                            actions: [
                              TextButton(
                                onPressed: () => Navigator.pop(dialog, false),
                                child: Text(copy['focusLater']),
                              ),
                              FilledButton(
                                onPressed: () => Navigator.pop(dialog, true),
                                child: Text(copy['focusAgree']),
                              ),
                            ],
                          ),
                        );
                        if (consent == true) {
                          await focusPlatform.invokeMethod<void>(
                            'accessibilitySettings',
                          );
                        }
                      },
                    ),
                    for (final app in choices)
                      CheckboxListTile(
                        title: Text(app.name),
                        value: selection.contains(app.id),
                        onChanged: (checked) async {
                          final selected = ref
                              .read(focusBlockedPackages)
                              .toSet();
                          if (checked == true) {
                            selected.add(app.id);
                          } else {
                            selected.remove(app.id);
                          }
                          await ref
                              .read(focusBlockedPackages.notifier)
                              .set(selected.toList());
                        },
                      ),
                  ],
                ),
        );
  }
}
