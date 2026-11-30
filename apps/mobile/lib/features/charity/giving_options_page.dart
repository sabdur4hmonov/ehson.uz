import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:share_plus/share_plus.dart';
import 'package:timezone/timezone.dart' as tz;

import '../../core/api.dart';
import '../../core/i18n.dart';
import '../prayer/prayer_config.dart';
import '../settings/settings_page.dart';
import '../zakat/calculation.dart';
import 'charity.dart';

final givingWorkspace = FutureProvider.autoDispose((ref) async {
  final api = ref.watch(apiProvider);
  final plan = await api.privateGet<Json>('/donation-plans/me');
  final groups = await api.privateGet<List<dynamic>>('/donation-groups');
  return (plan: plan['plan'] as Json?, groups: groups.cast<Json>());
});

final givingGroup = FutureProvider.autoDispose.family<Json, String>(
  (ref, id) => ref.watch(apiProvider).privateGet<Json>('/donation-groups/$id'),
);

class GivingOptionsPage extends ConsumerWidget {
  const GivingOptionsPage({super.key});

  void _form(BuildContext context, _GivingAction action) =>
      showDialog<void>(context: context, builder: (_) => _GivingForm(action));

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final copy = Copy.of(context);
    final signed = ref.watch(signedIn);
    return Scaffold(
      appBar: AppBar(title: Text(copy['givingOptions'])),
      body: !signed
          ? Center(
              child: FilledButton(
                onPressed: () => context.push('/login'),
                child: Text(copy['signIn']),
              ),
            )
          : ref
                .watch(givingWorkspace)
                .when(
                  loading: () =>
                      const Center(child: CircularProgressIndicator()),
                  error: (_, _) => Center(child: Text(copy['error'])),
                  data: (workspace) {
                    final plan = workspace.plan;
                    final active = plan?['active'] == true;
                    return ListView(
                      padding: const EdgeInsets.all(16),
                      children: [
                        Text(
                          copy['givingMonthly'],
                          style: Theme.of(context).textTheme.titleLarge,
                        ),
                        Text(copy['givingMonthlyMock']),
                        if (active && plan != null) ...[
                          Text(copy.money(plan['amountTiyin'] as String)),
                          Text(
                            '${copy['givingNext']} · ${_date(context, plan['nextDueAt'] as String)}',
                          ),
                        ],
                        Wrap(
                          spacing: 8,
                          children: [
                            FilledButton(
                              onPressed: () =>
                                  _form(context, _GivingAction.plan),
                              child: Text(copy['givingSetPlan']),
                            ),
                            if (active)
                              OutlinedButton(
                                onPressed: () =>
                                    _form(context, _GivingAction.cancelPlan),
                                child: Text(copy['givingCancelPlan']),
                              ),
                          ],
                        ),
                        const Divider(),
                        Text(
                          copy['givingGroups'],
                          style: Theme.of(context).textTheme.titleLarge,
                        ),
                        Wrap(
                          spacing: 8,
                          children: [
                            FilledButton(
                              onPressed: () =>
                                  _form(context, _GivingAction.create),
                              child: Text(copy['givingCreate']),
                            ),
                            OutlinedButton(
                              onPressed: () =>
                                  _form(context, _GivingAction.join),
                              child: Text(copy['givingJoin']),
                            ),
                          ],
                        ),
                        for (final group in workspace.groups)
                          ListTile(
                            title: Text(group['name'] as String),
                            subtitle: Text(
                              (group['campaign'] as Json?)?['title']
                                      as String? ??
                                  copy['giving_COMPANY'],
                            ),
                            onTap: () => context.push('/giving/${group['id']}'),
                          ),
                      ],
                    );
                  },
                ),
    );
  }
}

enum _GivingAction { plan, cancelPlan, create, join }

class _GivingForm extends ConsumerStatefulWidget {
  const _GivingForm(this.action);
  final _GivingAction action;

  @override
  ConsumerState<_GivingForm> createState() => _GivingFormState();
}

class _GivingFormState extends ConsumerState<_GivingForm> {
  final value = TextEditingController();
  String? campaignId;
  String kind = 'FAMILY';
  bool busy = false;
  bool failed = false;

  @override
  void dispose() {
    value.dispose();
    super.dispose();
  }

  Future<void> submit() async {
    setState(() {
      busy = true;
      failed = false;
    });
    final api = ref.read(apiProvider);
    try {
      final (path, body) = switch (widget.action) {
        _GivingAction.plan => (
          '/donation-plans/me',
          {'amountTiyin': '${somToTiyin(value.text)}'},
        ),
        _GivingAction.cancelPlan => (
          '/donation-plans/cancel',
          <String, Object?>{},
        ),
        _GivingAction.create => (
          '/donation-groups',
          {
            'name': value.text.trim(),
            'kind': kind,
            if (kind != 'COMPANY') 'campaignId': campaignId,
          },
        ),
        _GivingAction.join => (
          '/donation-groups/join',
          {'code': value.text.trim()},
        ),
      };
      await api.post(path, body, withSession: true);
      if (!mounted) return;
      ref.invalidate(givingWorkspace);
      Navigator.pop(context);
    } catch (_) {
      if (mounted) setState(() => failed = true);
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final copy = Copy.of(context);
    final action = widget.action;
    final key = switch (action) {
      _GivingAction.plan => 'givingSetPlan',
      _GivingAction.cancelPlan => 'givingCancelPlan',
      _GivingAction.create => 'givingCreate',
      _GivingAction.join => 'givingJoin',
    };
    return AlertDialog(
      title: Text(copy[key]),
      content: SingleChildScrollView(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            if (action == _GivingAction.cancelPlan)
              Text(copy['givingCancelPlanDetail'])
            else
              TextField(
                controller: value,
                enabled: !busy,
                keyboardType: action == _GivingAction.plan
                    ? const TextInputType.numberWithOptions(decimal: true)
                    : TextInputType.text,
                maxLength: switch (action) {
                  _GivingAction.create => 120,
                  _GivingAction.join => 32,
                  _ => null,
                },
                decoration: InputDecoration(
                  labelText:
                      copy[switch (action) {
                        _GivingAction.plan => 'amount',
                        _GivingAction.create => 'givingName',
                        _ => 'givingCode',
                      }],
                ),
              ),
            if (action == _GivingAction.create) ...[
              DropdownButtonFormField<String>(
                initialValue: kind,
                items: [
                  for (final item in ['FAMILY', 'TEAM', 'COMPANY'])
                    DropdownMenuItem(
                      value: item,
                      child: Text(copy['giving_$item']),
                    ),
                ],
                onChanged: busy
                    ? null
                    : (item) => setState(() => kind = item ?? 'FAMILY'),
              ),
              if (kind != 'COMPANY')
                _GivingCampaignPicker(
                  value: campaignId,
                  onChanged: busy
                      ? null
                      : (item) => setState(() => campaignId = item),
                ),
            ],
            if (failed) Text(copy['error']),
          ],
        ),
      ),
      actions: [
        FilledButton(
          onPressed:
              busy ||
                  (action == _GivingAction.create &&
                      kind != 'COMPANY' &&
                      campaignId == null)
              ? null
              : submit,
          child: Text(copy[key]),
        ),
      ],
    );
  }
}

class GivingGroupPage extends ConsumerStatefulWidget {
  const GivingGroupPage(this.id, {super.key});
  final String id;

  @override
  ConsumerState<GivingGroupPage> createState() => _GivingGroupPageState();
}

class _GivingGroupPageState extends ConsumerState<GivingGroupPage> {
  late final AppLifecycleListener _lifecycle;
  String? companyCampaignId;
  int? reportYear;
  bool downloading = false;
  String get id => widget.id;

  @override
  void initState() {
    super.initState();
    _lifecycle = AppLifecycleListener(
      onResume: () => ref.invalidate(givingGroup(id)),
    );
  }

  @override
  void dispose() {
    _lifecycle.dispose();
    super.dispose();
  }

  Future<void> donate(String campaignId) async {
    await context.push('/campaign/$campaignId/donate?group=$id');
    if (mounted) ref.invalidate(givingGroup(id));
  }

  Future<void> shareReport(int year, BuildContext button) async {
    if (downloading) return;
    setState(() => downloading = true);
    final copy = Copy.of(context);
    try {
      final data = await ref
          .read(apiProvider)
          .privateDownload(
            '/donation-groups/$id/annual-report/$year',
            query: {'locale': copy.tag},
          );
      if (!mounted || !button.mounted || !ref.read(signedIn)) return;
      final box = button.findRenderObject()! as RenderBox;
      await SharePlus.instance.share(
        ShareParams(
          files: [
            XFile.fromData(
              Uint8List.fromList(data),
              mimeType: 'application/pdf',
            ),
          ],
          fileNameOverrides: ['ehson-$year.pdf'],
          sharePositionOrigin: box.localToGlobal(Offset.zero) & box.size,
        ),
      );
    } catch (_) {
      if (mounted) {
        ScaffoldMessenger.of(
          context,
        ).showSnackBar(SnackBar(content: Text(copy['error'])));
      }
    } finally {
      if (mounted) setState(() => downloading = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final copy = Copy.of(context);
    return Scaffold(
      appBar: AppBar(title: Text(copy['givingGroups'])),
      body: !ref.watch(signedIn)
          ? Center(
              child: FilledButton(
                onPressed: () => context.push('/login'),
                child: Text(copy['signIn']),
              ),
            )
          : ref
                .watch(givingGroup(id))
                .when(
                  loading: () =>
                      const Center(child: CircularProgressIndicator()),
                  error: (_, _) => Center(child: Text(copy['error'])),
                  data: (group) {
                    final invite = group['inviteCode'] as String?;
                    final campaign = group['campaign'] as Json?;
                    final company = group['kind'] == 'COMPANY';
                    final currentYear = tz.TZDateTime.now(uzbekistan).year;
                    final created = DateTime.tryParse(
                      group['createdAt'] as String? ?? '',
                    );
                    final firstYear = created == null
                        ? currentYear
                        : tz.TZDateTime.from(created, uzbekistan).year;
                    return ListView(
                      padding: const EdgeInsets.all(16),
                      children: [
                        Text(
                          group['name'] as String,
                          style: Theme.of(context).textTheme.headlineSmall,
                        ),
                        Text(
                          company
                              ? copy['giving_COMPANY']
                              : campaign!['title'] as String,
                        ),
                        Text(
                          '${copy['givingPaid']} · ${copy.money(group['paidTiyin'] as String)}',
                        ),
                        Text(
                          '${copy['ZAKAT']} · ${copy.money(group['zakatTiyin'] as String)}',
                        ),
                        if (invite != null)
                          OutlinedButton.icon(
                            icon: const Icon(Icons.copy),
                            label: Text(copy['givingCopy']),
                            onPressed: () async {
                              await Clipboard.setData(
                                ClipboardData(text: invite),
                              );
                              if (context.mounted) {
                                ScaffoldMessenger.of(context).showSnackBar(
                                  SnackBar(content: Text(copy['givingCopied'])),
                                );
                              }
                            },
                          ),
                        if (company) ...[
                          _GivingCampaignPicker(
                            value: companyCampaignId,
                            onChanged: (item) =>
                                setState(() => companyCampaignId = item),
                          ),
                          FilledButton(
                            onPressed: companyCampaignId == null
                                ? null
                                : () => donate(companyCampaignId!),
                            child: Text(copy['donate']),
                          ),
                          if (group['owned'] == true) ...[
                            const Divider(),
                            DropdownButtonFormField<int>(
                              initialValue: reportYear ?? currentYear,
                              decoration: InputDecoration(
                                labelText: copy['givingReportYear'],
                              ),
                              items: [
                                for (
                                  var year = currentYear;
                                  year >= firstYear || year == currentYear;
                                  year--
                                )
                                  DropdownMenuItem(
                                    value: year,
                                    child: Text('$year'),
                                  ),
                              ],
                              onChanged: downloading
                                  ? null
                                  : (year) => setState(() => reportYear = year),
                            ),
                            Builder(
                              builder: (button) => OutlinedButton.icon(
                                icon: const Icon(Icons.picture_as_pdf_outlined),
                                onPressed: downloading
                                    ? null
                                    : () => shareReport(
                                        reportYear ?? currentYear,
                                        button,
                                      ),
                                label: Text(copy['givingAnnualReport']),
                              ),
                            ),
                          ],
                        ] else if (campaign?['state'] == 'COLLECTING')
                          FilledButton(
                            child: Text(copy['donate']),
                            onPressed: () =>
                                donate(group['campaignId'] as String),
                          ),
                      ],
                    );
                  },
                ),
    );
  }
}

class _GivingCampaignPicker extends ConsumerWidget {
  const _GivingCampaignPicker({required this.value, required this.onChanged});

  final String? value;
  final ValueChanged<String?>? onChanged;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final copy = Copy.of(context);
    return ref
        .watch(feedProvider((category: '', region: '', urgent: false)))
        .when(
          loading: () => const LinearProgressIndicator(),
          error: (_, _) => Text(copy['error']),
          data: (items) => DropdownButtonFormField<String>(
            isExpanded: true,
            initialValue: items.any((item) => item['id'] == value)
                ? value
                : null,
            decoration: InputDecoration(labelText: copy['givingCampaign']),
            items: [
              for (final item in items)
                DropdownMenuItem(
                  value: item['id'] as String,
                  child: Text(
                    item['title'] as String,
                    overflow: TextOverflow.ellipsis,
                  ),
                ),
            ],
            onChanged: onChanged,
          ),
        );
  }
}

String _date(BuildContext context, String iso) => MaterialLocalizations.of(
  context,
).formatMediumDate(tz.TZDateTime.from(DateTime.parse(iso), uzbekistan));
