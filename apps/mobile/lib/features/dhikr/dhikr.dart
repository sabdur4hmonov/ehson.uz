import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/i18n.dart';
import '../../core/reminders.dart';
import '../../core/store.dart';
import '../prayer/prayer_page.dart';

const reviewStatus = 'PENDING_EXPERTISE';
final reminderMinutes = StateNotifierProvider<Setting<int?>, int?>(
  (ref) => Setting(ref.watch(settings), 'dhikrMinutes', null),
);

class DhikrPage extends ConsumerWidget {
  const DhikrPage({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final copy = Copy.of(context);
    final minutes = ref.watch(reminderMinutes);
    Future<void> schedule(int? value) async {
      try {
        await syncDhikrReminder(value, ref.read(audible), copy);
        await ref.read(reminderMinutes.notifier).set(value);
      } catch (_) {
        if (context.mounted) {
          ScaffoldMessenger.of(context)
              .showSnackBar(SnackBar(content: Text(copy['error'])));
        }
      }
    }

    return ListView(
      padding: const EdgeInsets.all(20),
      children: [
        const Tasbih(),
        const SizedBox(height: 24),
        ListTile(
          title: Text(copy['dhikr']),
          subtitle: Text(copy['placeholder']),
          trailing: reviewStatus == 'PENDING_EXPERTISE'
              ? Chip(label: Text(copy['review']))
              : null,
        ),
        ListTile(
          leading: const Icon(Icons.schedule),
          title: Text(copy['reminder']),
          subtitle: minutes == null
              ? null
              : Text(
                  TimeOfDay(
                    hour: minutes ~/ 60,
                    minute: minutes % 60,
                  ).format(context),
                ),
          onTap: () async {
            final choice = await showTimePicker(
              context: context,
              initialTime: minutes == null
                  ? const TimeOfDay(hour: 8, minute: 0)
                  : TimeOfDay(hour: minutes ~/ 60, minute: minutes % 60),
            );
            if (choice != null && await reminderPermission()) {
              await schedule(choice.hour * 60 + choice.minute);
            }
          },
          trailing: minutes == null
              ? null
              : IconButton(
                  tooltip: copy['reset'],
                  icon: const Icon(Icons.clear),
                  onPressed: () => schedule(null),
                ),
        ),
      ],
    );
  }
}

class Tasbih extends ConsumerWidget {
  const Tasbih({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final copy = Copy.of(context);
    final count = ref.watch(tasbihCount);
    final goal = ref.watch(tasbihTarget);
    final vibrate = ref.watch(haptics);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Text(copy['tasbih'], style: Theme.of(context).textTheme.headlineSmall),
        const SizedBox(height: 12),
        FilledButton(
          style: FilledButton.styleFrom(
            minimumSize: const Size(100, 176),
            shape: RoundedRectangleBorder(
              borderRadius: BorderRadius.circular(22),
            ),
          ),
          onPressed: () async {
            final next = ref.read(tasbihCount) + 1;
            await ref.read(tasbihCount.notifier).set(next);
            if (vibrate) {
              await (next % goal == 0
                  ? HapticFeedback.mediumImpact()
                  : HapticFeedback.selectionClick());
            }
          },
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              Text('$count', style: const TextStyle(fontSize: 48)),
              Text(copy['count']),
            ],
          ),
        ),
        const SizedBox(height: 12),
        LinearProgressIndicator(
          value: count >= goal ? 1 : count / goal,
          semanticsLabel: copy['goal'],
        ),
        const SizedBox(height: 16),
        Wrap(
          spacing: 8,
          children: [
            for (final number in [33, 99, 100])
              ChoiceChip(
                label: Text('$number'),
                selected: number == goal,
                onSelected: (_) => ref.read(tasbihTarget.notifier).set(number),
              ),
          ],
        ),
        SwitchListTile(
          contentPadding: EdgeInsets.zero,
          title: Text(copy['vibration']),
          value: vibrate,
          onChanged: ref.read(haptics.notifier).set,
        ),
        OutlinedButton(
          onPressed: () => ref.read(tasbihCount.notifier).set(0),
          child: Text(copy['reset']),
        ),
      ],
    );
  }
}
