import 'dart:convert';

import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../core/api.dart';
import '../../core/i18n.dart';
import '../settings/settings_page.dart';
import 'blood_data.dart';

class BloodPage extends ConsumerStatefulWidget {
  const BloodPage({super.key});

  @override
  ConsumerState<BloodPage> createState() => _BloodPageState();
}

class _BloodPageState extends ConsumerState<BloodPage> {
  bool busy = false;
  List<Json>? matches;
  DateTime? cooldown;

  Future<void> run(Future<void> Function(Api) action) async {
    if (busy) return;
    setState(() => busy = true);
    try {
      await action(ref.read(apiProvider));
    } catch (error) {
      if (!mounted) return;
      final data = error is DioException ? error.response?.data : null;
      final code = data is Map ? data['code'] : null;
      final key = error is BloodLocationError
          ? 'locationUnavailable'
          : switch (code) {
              'BLOOD_COOLDOWN_ACTIVE' => 'bloodWait',
              'BLOOD_REQUEST_NOT_AVAILABLE' => 'bloodRequestUnavailable',
              _ => 'error',
            };
      ScaffoldMessenger.of(
        context,
      ).showSnackBar(SnackBar(content: Text(Copy.of(context)[key])));
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  Future<void> edit(String actorId, DonorCard? card) async {
    final result = await showDialog<DonorCard>(
      context: context,
      builder: (context) => _BloodCardDialog(card),
    );
    if (!mounted || result == null) return;
    await run((_) async {
      await secureBloodCard.write(
        key: bloodCardKey(actorId),
        value: jsonEncode({
          'bloodGroup': result.group,
          'lastDonatedOn': result.lastDonatedOn,
        }),
      );
      if (!mounted) return;
      setState(() {
        matches = null;
        cooldown = null;
      });
      ref.invalidate(bloodWorkspace);
    });
  }

  Future<void> find(DonorCard card) => run((api) async {
    final response = await api.post(
      '/blood/matches',
      await bloodMatchBody(card),
      withSession: true,
    );
    if (!mounted) return;
    setState(() {
      matches = (response['requests'] as List).cast<Json>();
      final date = response['cooldownUntil'] as String?;
      cooldown = date == null ? null : DateTime.parse(date).toLocal();
    });
  });

  Future<void> respond(DonorCard card, String id) => run((api) async {
    await api.post(
      '/blood/requests/$id/respond',
      await bloodMatchBody(card),
      withSession: true,
    );
    if (!mounted) return;
    setState(() => matches?.removeWhere((entry) => entry['id'] == id));
    ref.invalidate(bloodWorkspace);
  });

  Future<void> withdraw(String id) => run((api) async {
    await api.post('/blood/responses/$id/withdraw', {}, withSession: true);
    if (mounted) ref.invalidate(bloodWorkspace);
  });

  @override
  Widget build(BuildContext context) {
    final copy = Copy.of(context);
    final signed = ref.watch(signedIn);
    return Scaffold(
      appBar: AppBar(title: Text(copy['blood'])),
      body: !signed
          ? Center(
              child: FilledButton(
                onPressed: () => context.push('/login'),
                child: Text(copy['signIn']),
              ),
            )
          : ref
                .watch(bloodWorkspace)
                .when(
                  loading: () =>
                      const Center(child: CircularProgressIndicator()),
                  error: (_, _) => Center(
                    child: TextButton(
                      onPressed: () => ref.invalidate(bloodWorkspace),
                      child: Text(copy['retry']),
                    ),
                  ),
                  data: (workspace) {
                    final card = workspace.card;
                    final found = matches;
                    return ListView(
                      padding: const EdgeInsets.all(20),
                      children: [
                        if (ref.watch(bloodHospitals).valueOrNull?.isNotEmpty ==
                            true)
                          OutlinedButton(
                            onPressed: () => context.push('/blood/hospital'),
                            child: Text(copy['bloodHospitalWorkspace']),
                          ),
                        Text(
                          copy['bloodCard'],
                          style: Theme.of(context).textTheme.titleLarge,
                        ),
                        Text(copy['bloodCardPrivate']),
                        if (card != null) ...[
                          Text(
                            '${copy['bloodGroup']} ${bloodGroups[card.group]}',
                          ),
                          if (card.lastDonatedOn != null)
                            Text(
                              '${copy['bloodLastDate']} ${card.lastDonatedOn}',
                            ),
                        ],
                        OutlinedButton(
                          onPressed: busy
                              ? null
                              : () => edit(workspace.actorId, card),
                          child: Text(copy['bloodEditCard']),
                        ),
                        Text(copy['bloodMedicalScreening']),
                        if (card != null)
                          FilledButton.icon(
                            onPressed: busy ? null : () => find(card),
                            icon: const Icon(Icons.location_searching),
                            label: Text(copy['bloodFind']),
                          ),
                        if (cooldown != null)
                          Text(
                            '${copy['bloodWait']} ${MaterialLocalizations.of(context).formatMediumDate(cooldown!)}',
                          )
                        else if (found?.isEmpty == true)
                          Text(copy['bloodNoRequests']),
                        if (busy) const LinearProgressIndicator(),
                        if (card != null)
                          for (final result in found ?? const <Json>[])
                            ListTile(
                              contentPadding: EdgeInsets.zero,
                              title: Text(result['hospital'] as String),
                              subtitle: Text(result['locationName'] as String),
                              trailing: TextButton(
                                onPressed: busy
                                    ? null
                                    : () =>
                                          respond(card, result['id'] as String),
                                child: Text(copy['bloodRespond']),
                              ),
                            ),
                        const Divider(),
                        Text(
                          copy['bloodActivity'],
                          style: Theme.of(context).textTheme.titleLarge,
                        ),
                        if (workspace.activity.isEmpty) Text(copy['empty']),
                        for (final response in workspace.activity)
                          activityTile(copy, response),
                      ],
                    );
                  },
                ),
    );
  }

  Widget activityTile(Copy copy, Json response) {
    final request = response['request'] as Json;
    final hospital = request['hospital'] as Json;
    final active =
        hospital['active'] == true &&
        request['closedAt'] == null &&
        DateTime.parse(request['expiresAt'] as String).isAfter(DateTime.now());
    final completed = response['completedAt'] as String?;
    final code = response['id'] as String;
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(12),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text((hospital['payee'] as Json)['name'] as String),
            Text(hospital['locationName'] as String),
            if (completed != null)
              Text(
                '${copy['bloodCompleted']} ${MaterialLocalizations.of(context).formatMediumDate(DateTime.parse(completed).toLocal())}',
              )
            else if (active) ...[
              Text(copy['bloodShowCode']),
              SelectableText(code),
              Wrap(
                spacing: 8,
                children: [
                  TextButton(
                    onPressed: () =>
                        Clipboard.setData(ClipboardData(text: code)),
                    child: Text(copy['bloodCopyCode']),
                  ),
                  TextButton(
                    onPressed: busy ? null : () => withdraw(code),
                    child: Text(copy['bloodWithdraw']),
                  ),
                ],
              ),
            ] else
              Text(copy['bloodRequestUnavailable']),
          ],
        ),
      ),
    );
  }
}

class _BloodCardDialog extends StatefulWidget {
  const _BloodCardDialog(this.card);
  final DonorCard? card;

  @override
  State<_BloodCardDialog> createState() => _BloodCardDialogState();
}

class _BloodCardDialogState extends State<_BloodCardDialog> {
  late String? group = widget.card?.group;
  late String? lastDate = widget.card?.lastDonatedOn;

  @override
  Widget build(BuildContext context) {
    final copy = Copy.of(context);
    return AlertDialog(
      title: Text(copy['bloodCard']),
      content: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          DropdownButtonFormField<String>(
            initialValue: group,
            decoration: InputDecoration(labelText: copy['bloodGroup']),
            items: [
              for (final item in bloodGroups.entries)
                DropdownMenuItem(value: item.key, child: Text(item.value)),
            ],
            onChanged: (value) => setState(() => group = value),
          ),
          TextButton(
            onPressed: () async {
              final now = DateTime.now();
              final selected = await showDatePicker(
                context: context,
                firstDate: DateTime(1920),
                lastDate: now,
                initialDate: DateTime.tryParse(lastDate ?? '') ?? now,
              );
              if (mounted && selected != null) {
                setState(
                  () => lastDate = selected.toIso8601String().substring(0, 10),
                );
              }
            },
            child: Text('${copy['bloodLastDate']} ${lastDate ?? ''}'),
          ),
          if (lastDate != null)
            TextButton(
              onPressed: () => setState(() => lastDate = null),
              child: Text(copy['bloodClearDate']),
            ),
        ],
      ),
      actions: [
        TextButton(
          onPressed: () => Navigator.pop(context),
          child: Text(MaterialLocalizations.of(context).cancelButtonLabel),
        ),
        FilledButton(
          onPressed: group == null
              ? null
              : () => Navigator.pop(context, (
                  group: group!,
                  lastDonatedOn: lastDate,
                )),
          child: Text(MaterialLocalizations.of(context).okButtonLabel),
        ),
      ],
    );
  }
}
