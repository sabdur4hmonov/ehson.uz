import 'dart:math';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../core/api.dart';
import '../../core/i18n.dart';
import '../settings/settings_page.dart';

final profilesProvider = FutureProvider.autoDispose<List<Json>>((ref) async {
  final profiles = await ref
      .watch(apiProvider)
      .get<List<dynamic>>('/orphans', cacheable: false);
  return profiles.cast<Json>();
});

final sponsorshipsProvider = FutureProvider.autoDispose<List<Json>>((
  ref,
) async {
  if (!ref.watch(signedIn)) return [];
  final plans = await ref
      .watch(apiProvider)
      .privateGet<List<dynamic>>('/orphans/sponsorships/me');
  return plans.cast<Json>();
});

final sponsorshipActivity = FutureProvider.autoDispose
    .family<({List<Json> reports, List<Json> messages}), String>((
      ref,
      id,
    ) async {
      final api = ref.watch(apiProvider);
      final path = '/orphans/sponsorships/$id';
      final reports = await api.privateGet<List<dynamic>>('$path/reports');
      final messages = await api.privateGet<List<dynamic>>('$path/messages');
      return (reports: reports.cast<Json>(), messages: messages.cast<Json>());
    });

String _requestId() {
  final random = Random.secure();
  final bytes = List.generate(16, (_) => random.nextInt(256));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  final hex = bytes
      .map((byte) => byte.toRadixString(16).padLeft(2, '0'))
      .join();
  return '${hex.substring(0, 8)}-${hex.substring(8, 12)}-'
      '${hex.substring(12, 16)}-${hex.substring(16, 20)}-${hex.substring(20)}';
}

String _needs(Copy copy, String key, Json profile) =>
    (profile[key] as List<dynamic>)
        .cast<String>()
        .map((need) => copy['sponsorNeed_$need'])
        .join(', ');

class SponsorshipPage extends ConsumerWidget {
  const SponsorshipPage({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final copy = Copy.of(context);
    final signed = ref.watch(signedIn);
    return Scaffold(
      appBar: AppBar(title: Text(copy['sponsorship'])),
      body: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          if (signed) ...[
            Text(copy['sponsorshipMine']),
            ref
                .watch(sponsorshipsProvider)
                .when(
                  loading: () => const LinearProgressIndicator(),
                  error: (_, _) => Text(copy['error']),
                  data: (plans) => Column(
                    children: [
                      if (plans.isEmpty) Text(copy['sponsorshipEmpty']),
                      for (final plan in plans)
                        ListTile(
                          title: Text(
                            (plan['profile'] as Json)['firstName'] as String,
                          ),
                          subtitle: Text(
                            '${copy.money(plan['monthlyTiyin'] as String)} · '
                            '${copy['sponsorStatus_${plan['status']}']}',
                          ),
                          onTap: () => showModalBottomSheet<void>(
                            context: context,
                            isScrollControlled: true,
                            builder: (_) => _SponsorshipDetails(plan),
                          ),
                        ),
                    ],
                  ),
                ),
            const Divider(),
          ],
          ref
              .watch(profilesProvider)
              .when(
                loading: () => const LinearProgressIndicator(),
                error: (_, _) => Text(copy['error']),
                data: (profiles) => Column(
                  children: [
                    if (profiles.isEmpty) Text(copy['sponsorshipEmpty']),
                    for (final profile in profiles)
                      Card(
                        child: ListTile(
                          title: Text(profile['firstName'] as String),
                          subtitle: Text(
                            '${copy['sponsor_${profile['ageRange']}']} · '
                            '${copy['sponsorRegion_${profile['region']}']}\n'
                            '${_needs(copy, 'needs', profile)}',
                          ),
                          trailing: const Icon(Icons.chevron_right),
                          onTap: () {
                            if (!signed) {
                              context.push('/login');
                              return;
                            }
                            showDialog<void>(
                              context: context,
                              builder: (_) => _StartSponsorship(profile),
                            );
                          },
                        ),
                      ),
                  ],
                ),
              ),
        ],
      ),
    );
  }
}

class _StartSponsorship extends ConsumerStatefulWidget {
  const _StartSponsorship(this.profile);
  final Json profile;

  @override
  ConsumerState<_StartSponsorship> createState() => _StartSponsorshipState();
}

class _StartSponsorshipState extends ConsumerState<_StartSponsorship> {
  final amount = TextEditingController();
  String? lastAmount;
  String? requestId;
  bool busy = false;
  bool failed = false;

  @override
  void dispose() {
    amount.dispose();
    super.dispose();
  }

  Future<void> start() async {
    final entered = amount.text.trim();
    if (!RegExp(r'^[1-9][0-9]{3,13}$').hasMatch(entered)) {
      setState(() => failed = true);
      return;
    }
    if (entered != lastAmount) {
      lastAmount = entered;
      requestId = _requestId();
    }
    setState(() {
      busy = true;
      failed = false;
    });
    try {
      await ref.read(apiProvider).post(
        '/orphans/${widget.profile['id']}/sponsorships',
        {'requestId': requestId, 'monthlyTiyin': '${entered}00'},
        withSession: true,
      );
      ref.invalidate(sponsorshipsProvider);
      if (mounted) Navigator.of(context).pop();
    } catch (_) {
      if (mounted) setState(() => failed = true);
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final copy = Copy.of(context);
    return AlertDialog(
      title: Text(widget.profile['firstName'] as String),
      content: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          Text(copy['sponsorshipMock']),
          TextField(
            controller: amount,
            enabled: !busy,
            keyboardType: TextInputType.number,
            decoration: InputDecoration(labelText: copy['sponsorshipMonthly']),
          ),
          if (failed) Text(copy['error']),
        ],
      ),
      actions: [
        FilledButton(
          onPressed: busy ? null : start,
          child: Text(copy['sponsorshipStart']),
        ),
      ],
    );
  }
}

class _SponsorshipDetails extends ConsumerStatefulWidget {
  const _SponsorshipDetails(this.plan);
  final Json plan;

  @override
  ConsumerState<_SponsorshipDetails> createState() =>
      _SponsorshipDetailsState();
}

class _SponsorshipDetailsState extends ConsumerState<_SponsorshipDetails> {
  String topic = 'QUARTERLY_REPORT';
  bool busy = false;
  bool failed = false;
  late final id = widget.plan['id'] as String;

  Future<void> send(String action, Json data) async {
    setState(() {
      busy = true;
      failed = false;
    });
    try {
      await ref
          .read(apiProvider)
          .post('/orphans/sponsorships/$id/$action', data, withSession: true);
      ref.invalidate(sponsorshipActivity(id));
      if (action == 'cancel') {
        ref.invalidate(sponsorshipsProvider);
        if (mounted) Navigator.of(context).pop();
      }
    } catch (_) {
      if (mounted) setState(() => failed = true);
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final copy = Copy.of(context);
    return SafeArea(
      child: ListView(
        shrinkWrap: true,
        padding: const EdgeInsets.all(20),
        children: [
          ref
              .watch(sponsorshipActivity(id))
              .when(
                loading: () => const LinearProgressIndicator(),
                error: (_, _) => Text(copy['error']),
                data: (activity) => Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(copy['sponsorshipReports']),
                    for (final report in activity.reports)
                      ListTile(
                        title: Text('${report['year']} / ${report['quarter']}'),
                        subtitle: Text(
                          '${copy.money(report['spentTiyin'] as String)}\n${_needs(copy, 'needsCovered', report)}',
                        ),
                      ),
                    Text(copy['sponsorshipInbox']),
                    for (final message in activity.messages)
                      ListTile(
                        title: Text(copy['sponsorMessage_${message['topic']}']),
                        subtitle: Text(
                          copy['sponsorMessage_${message['response'] ?? 'WAITING'}'],
                        ),
                      ),
                  ],
                ),
              ),
          if (widget.plan['status'] == 'ACTIVE') ...[
            DropdownButtonFormField<String>(
              initialValue: topic,
              items: [
                for (final value in ['QUARTERLY_REPORT', 'SUPPORT', 'ACCOUNT'])
                  DropdownMenuItem(
                    value: value,
                    child: Text(copy['sponsorMessage_$value']),
                  ),
              ],
              onChanged: busy
                  ? null
                  : (value) => setState(() => topic = value!),
            ),
            OutlinedButton(
              onPressed: busy ? null : () => send('messages', {'topic': topic}),
              child: Text(copy['sponsorshipSend']),
            ),
            TextButton(
              onPressed: busy ? null : () => send('cancel', {}),
              child: Text(copy['sponsorshipCancel']),
            ),
          ],
          if (failed) Text(copy['error']),
        ],
      ),
    );
  }
}
