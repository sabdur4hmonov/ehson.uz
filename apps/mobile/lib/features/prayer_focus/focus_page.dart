import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:timezone/timezone.dart' as tz;

import '../../core/i18n.dart';
import '../../core/reminders.dart';
import '../prayer/prayer_config.dart';
import '../prayer/prayer_page.dart';
import '../qazo/qazo_page.dart';
import '../qazo/worship_ledger.dart';
import 'focus_platform.dart';
import 'focus_settings.dart';

class PrayerFocusPage extends ConsumerWidget {
  const PrayerFocusPage({super.key});

  Future<void> _reschedule(WidgetRef ref, Copy copy) async {
    await syncPrayerReminders(
      ref.read(currentCity),
      ref.read(prayerAlerts).toSet(),
      ref.read(audible),
      copy,
      focus: ref.read(focusEnabled),
      pauseUntil: ref.read(focusPauseUntil),
      fullScreen: ref.read(focusFullScreen),
    );
  }

  void _message(ScaffoldMessengerState messenger, String text) {
    if (messenger.mounted) {
      messenger.showSnackBar(SnackBar(content: Text(text)));
    }
  }

  Future<void> _pause(BuildContext context, WidgetRef ref, int hours) async {
    final copy = Copy.of(context);
    final messenger = ScaffoldMessenger.of(context);
    final until = hours == 0
        ? 0
        : DateTime.now().add(Duration(hours: hours)).millisecondsSinceEpoch;
    try {
      await ref.read(focusPauseUntil.notifier).set(until);
      if (context.mounted) await _reschedule(ref, copy);
    } catch (_) {
      _message(messenger, copy['error']);
    }
  }

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final copy = Copy.of(context);
    final messenger = ScaffoldMessenger.of(context);
    final enabled = ref.watch(focusEnabled);
    final now = ref.watch(tick).valueOrNull ?? DateTime.now();
    final until = ref.watch(focusPauseUntil);
    final paused = enabled && !focusActiveAt(enabled, until, now);
    final currentPause = tz.TZDateTime.from(
      DateTime.fromMillisecondsSinceEpoch(until),
      uzbekistan,
    );
    return Scaffold(
      appBar: AppBar(title: Text(copy['focusTitle'])),
      body: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          SwitchListTile(
            title: Text(copy['focusEnable']),
            subtitle: Text(copy['focusPrivate']),
            value: enabled,
            onChanged: (value) async {
              try {
                if (value && !await reminderPermission()) {
                  _message(messenger, copy['ramadanPermission']);
                  return;
                }
                if (!context.mounted) return;
                await ref.read(focusEnabled.notifier).set(value);
                if (context.mounted) await _reschedule(ref, copy);
              } catch (_) {
                _message(messenger, copy['error']);
              }
            },
          ),
          if (enabled) ...[
            if (kDebugMode && defaultTargetPlatform == TargetPlatform.android)
              SwitchListTile(
                title: Text(copy['focusFullScreen']),
                subtitle: Text(copy['focusFullScreenPreview']),
                value: ref.watch(focusFullScreen),
                onChanged: (value) async {
                  try {
                    if (value && !await fullScreenReminderPermission()) {
                      _message(messenger, copy['focusFullScreenDenied']);
                      return;
                    }
                    if (!context.mounted) return;
                    await ref.read(focusFullScreen.notifier).set(value);
                    if (context.mounted) await _reschedule(ref, copy);
                  } catch (_) {
                    _message(messenger, copy['error']);
                  }
                },
              ),
            if (paused)
              Text(
                '${copy['focusPaused']} · ${MaterialLocalizations.of(context).formatMediumDate(currentPause)} ${timeLabel(currentPause)}',
              ),
            if (paused)
              TextButton(
                onPressed: () => _pause(context, ref, 0),
                child: Text(copy['focusResume']),
              ),
            ListTile(
              title: Text(copy['focusIllness']),
              subtitle: Text(copy['focusPauseDay']),
              onTap: () => _pause(context, ref, 24),
            ),
            ListTile(
              title: Text(copy['focusTravel']),
              subtitle: Text(copy['focusPauseDay']),
              onTap: () => _pause(context, ref, 24),
            ),
            ListTile(
              title: Text(copy['focusWomen']),
              subtitle: Text(copy['focusPauseDay']),
              onTap: () => _pause(context, ref, 24),
            ),
            ListTile(
              title: Text(copy['rakahTitle']),
              onTap: () => context.push('/prayer-focus/counter'),
            ),
          ],
          const FocusPlatformOptions(),
        ],
      ),
    );
  }
}

class PrayerFocusAlertPage extends ConsumerStatefulWidget {
  const PrayerFocusAlertPage({
    required this.day,
    required this.prayer,
    super.key,
  });
  final String day;
  final String prayer;

  @override
  ConsumerState<PrayerFocusAlertPage> createState() =>
      _PrayerFocusAlertPageState();
}

class _PrayerFocusAlertPageState extends ConsumerState<PrayerFocusAlertPage> {
  bool busy = false;

  @override
  Widget build(BuildContext context) {
    final copy = Copy.of(context);
    final payload = parseFocusPayload(
      'prayer-focus:${widget.day}:${widget.prayer}',
    );
    final date = payload == null
        ? null
        : DateTime.parse('${payload.day}T00:00:00Z');
    return Scaffold(
      appBar: AppBar(title: Text(copy['focusTitle'])),
      body: SafeArea(
        child: Center(
          child: Padding(
            padding: const EdgeInsets.all(24),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                Text(
                  copy['focusPrompt'],
                  style: Theme.of(context).textTheme.titleLarge,
                ),
                if (date != null) ...[
                  Text(
                    copy[widget.prayer],
                    style: Theme.of(context).textTheme.headlineLarge,
                  ),
                  Text(
                    MaterialLocalizations.of(context).formatMediumDate(date),
                  ),
                  const SizedBox(height: 20),
                  FilledButton(
                    onPressed: busy
                        ? null
                        : () async {
                            setState(() => busy = true);
                            try {
                              final ledger = WorshipLedger.decode(
                                ref.read(worshipLog),
                              );
                              await ref
                                  .read(worshipLog.notifier)
                                  .set(
                                    ledger
                                        .mark(date, widget.prayer, true)
                                        .toJson(),
                                  );
                              if (!context.mounted) return;
                              if (context.canPop()) {
                                context.pop();
                              } else {
                                context.go('/prayer');
                              }
                            } catch (_) {
                              if (mounted) {
                                setState(() => busy = false);
                                ScaffoldMessenger.of(context).showSnackBar(
                                  SnackBar(content: Text(copy['error'])),
                                );
                              }
                            }
                          },
                    child: Text(copy['focusDone']),
                  ),
                ],
                TextButton(
                  onPressed: () => context.push('/prayer-focus'),
                  child: Text(copy['focusOptions']),
                ),
                TextButton(
                  onPressed: () => context.push('/prayer-focus/counter'),
                  child: Text(copy['rakahTitle']),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}
