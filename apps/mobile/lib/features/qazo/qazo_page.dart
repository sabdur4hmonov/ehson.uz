import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:timezone/timezone.dart' as tz;

import '../../core/i18n.dart';
import '../../core/store.dart';
import '../prayer/prayer_config.dart';
import '../prayer/prayer_page.dart';
import 'worship_ledger.dart';

final worshipLog =
    StateNotifierProvider<Setting<Map<String, Object>>, Map<String, Object>>(
      (ref) => Setting(
        ref.watch(settings),
        'worship-ledger',
        const <String, Object>{},
        decode: (data) => WorshipLedger.decode(data).toJson(),
      ),
    );

class QazoPage extends ConsumerStatefulWidget {
  const QazoPage({super.key});

  @override
  ConsumerState<QazoPage> createState() => _QazoPageState();
}

class _QazoPageState extends ConsumerState<QazoPage> {
  DateTime? selected;

  void _update(WorshipLedger Function(WorshipLedger) change) {
    final current = WorshipLedger.decode(ref.read(worshipLog));
    ref.read(worshipLog.notifier).set(change(current).toJson());
  }

  @override
  Widget build(BuildContext context) {
    final copy = Copy.of(context);
    final ledger = WorshipLedger.decode(ref.watch(worshipLog));
    final local = tz.TZDateTime.from(
      ref.watch(tick).valueOrNull ?? DateTime.now(),
      uzbekistan,
    );
    final today = DateTime(local.year, local.month, local.day);
    final firstDate = DateTime(today.year - 1, today.month, today.day);
    final chosenDate = selected ?? today;
    final date = chosenDate.isBefore(firstDate) || chosenDate.isAfter(today)
        ? today
        : chosenDate;
    final material = MaterialLocalizations.of(context);
    return Scaffold(
      appBar: AppBar(title: Text(copy['qazo'])),
      body: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          Text(copy['qazoPrivate']),
          const SizedBox(height: 12),
          for (final prayer in prayerIds)
            ListTile(
              title: Text(copy[prayer]),
              trailing: Row(
                mainAxisSize: MainAxisSize.min,
                children: [
                  IconButton(
                    tooltip: '${copy[prayer]} · ${copy['qazoRemove']}',
                    onPressed: (ledger.missed[prayer] ?? 0) == 0
                        ? null
                        : () => _update(
                            (record) => record.adjustMissed(prayer, -1),
                          ),
                    icon: const Icon(Icons.remove_circle_outline),
                  ),
                  Text('${ledger.missed[prayer] ?? 0}'),
                  IconButton(
                    tooltip: '${copy[prayer]} · ${copy['qazoAdd']}',
                    onPressed: () =>
                        _update((record) => record.adjustMissed(prayer, 1)),
                    icon: const Icon(Icons.add_circle_outline),
                  ),
                ],
              ),
            ),
          const Divider(),
          Text(
            '${copy['qazoStreak']} · ${ledger.streak(today)}',
            style: Theme.of(context).textTheme.titleMedium,
          ),
          Text(copy['qazoStreakDetail']),
          Align(
            alignment: Alignment.centerLeft,
            child: OutlinedButton.icon(
              icon: const Icon(Icons.calendar_month_outlined),
              label: Text(material.formatMediumDate(date)),
              onPressed: () async {
                final picked = await showDatePicker(
                  context: context,
                  initialDate: date,
                  firstDate: firstDate,
                  lastDate: today,
                );
                if (picked != null && mounted) {
                  setState(() => selected = picked);
                }
              },
            ),
          ),
          for (final prayer in prayerIds)
            CheckboxListTile(
              title: Text(copy[prayer]),
              value: ledger.completedOn(date).contains(prayer),
              onChanged: (value) =>
                  _update((record) => record.mark(date, prayer, value == true)),
            ),
        ],
      ),
    );
  }
}
