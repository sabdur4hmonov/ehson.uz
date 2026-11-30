import 'dart:math' as math;

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:url_launcher/url_launcher.dart';

import '../../core/api.dart';
import '../../core/i18n.dart';
import '../zakat/calculation.dart';

const categories = [
  'MEDICAL',
  'HOUSING',
  'FOOD',
  'EDUCATION',
  'STUDENT_CONTRACT',
  'DEBT',
  'OTHER',
];
const donationTypes = ['SADAQA', 'ZAKAT', 'FITR', 'FIDYA', 'VAQF'];
typedef Filters = ({String category, String region, bool urgent});
final feedProvider = FutureProvider.autoDispose.family<List<Json>, Filters>((
  ref,
  filters,
) async {
  final api = ref.watch(apiProvider);
  final data = await api.get<List<dynamic>>(
    '/campaigns',
    query: {
      if (filters.category.isNotEmpty) 'category': filters.category,
      if (filters.region.isNotEmpty) 'region': filters.region,
      if (filters.urgent) 'urgent': true,
    },
  );
  return data.map((item) => Map<String, dynamic>.from(item as Map)).toList();
});
final campaignProvider = FutureProvider.autoDispose.family<Json, String>(
  (ref, id) => ref.watch(apiProvider).get<Json>('/campaigns/$id'),
);
final reportProvider = FutureProvider.autoDispose.family<List<dynamic>, String>(
  (ref, id) =>
      ref.watch(apiProvider).get<List<dynamic>>('/reports/campaign/$id'),
);

class CharityPage extends ConsumerStatefulWidget {
  const CharityPage({super.key});

  @override
  ConsumerState<CharityPage> createState() => _CharityPageState();
}

class _CharityPageState extends ConsumerState<CharityPage> {
  String category = '';
  final region = TextEditingController();
  bool urgent = false;
  Filters filters = (category: '', region: '', urgent: false);

  @override
  void dispose() {
    region.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final copy = Copy.of(context);
    final feed = ref.watch(feedProvider(filters));
    return RefreshIndicator(
      onRefresh: () => ref.refresh(feedProvider(filters).future),
      child: ListView(
        padding: const EdgeInsets.all(20),
        children: [
          ListTile(
            leading: const Icon(Icons.add_circle_outline),
            title: Text(copy['application']),
            onTap: () => context.push('/application'),
          ),
          ListTile(
            leading: const Icon(Icons.volunteer_activism_outlined),
            title: Text(copy['sponsorship']),
            onTap: () => context.push('/sponsorship'),
          ),
          ListTile(
            leading: const Icon(Icons.groups_outlined),
            title: Text(copy['givingOptions']),
            onTap: () => context.push('/giving'),
          ),
          ListTile(
            leading: const Icon(Icons.bakery_dining_outlined),
            title: Text(copy['bakery']),
            onTap: () => context.push('/bakery'),
          ),
          ListTile(
            leading: const Icon(Icons.inventory_2_outlined),
            title: Text(copy['natura']),
            onTap: () => context.push('/natura'),
          ),
          DropdownButtonFormField<String>(
            initialValue: category,
            decoration: InputDecoration(labelText: copy['category']),
            items: [
              DropdownMenuItem(value: '', child: Text(copy['all'])),
              for (final item in categories)
                DropdownMenuItem(value: item, child: Text(copy[item])),
            ],
            onChanged: (value) => setState(() => category = value ?? ''),
          ),
          const SizedBox(height: 8),
          TextField(
            controller: region,
            decoration: InputDecoration(labelText: copy['region']),
          ),
          SwitchListTile(
            contentPadding: EdgeInsets.zero,
            title: Text(copy['urgent']),
            value: urgent,
            onChanged: (value) => setState(() => urgent = value),
          ),
          FilledButton(
            onPressed: () => setState(
              () => filters = (
                category: category,
                region: region.text.trim(),
                urgent: urgent,
              ),
            ),
            child: Text(copy['apply']),
          ),
          const SizedBox(height: 12),
          ...feed.when(
            data: (items) => items.isEmpty
                ? [Text(copy['empty'])]
                : items.map((item) => CampaignTile(item)).toList(),
            loading: () => [const Center(child: CircularProgressIndicator())],
            error: (_, _) => [
              TextButton(
                onPressed: () => ref.invalidate(feedProvider(filters)),
                child: Text(copy['retry']),
              ),
            ],
          ),
        ],
      ),
    );
  }
}

class CampaignTile extends StatelessWidget {
  const CampaignTile(this.campaign, {super.key});
  final Json campaign;

  @override
  Widget build(BuildContext context) {
    final copy = Copy.of(context);
    final target = BigInt.parse(campaign['targetTiyin'] as String);
    final amount = BigInt.parse(campaign['collectedTiyin'] as String);
    final progress = target == BigInt.zero
        ? 0.0
        : (amount / target).clamp(0.0, 1.0).toDouble();
    return Card(
      child: ListTile(
        title: Text(campaign['title'] as String),
        onTap: () => context.push('/campaign/${campaign['id']}'),
        subtitle: Padding(
          padding: const EdgeInsets.only(top: 8),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              LinearProgressIndicator(
                value: progress,
                semanticsLabel: copy['collected'],
              ),
              const SizedBox(height: 6),
              Text(copy.money('$amount')),
            ],
          ),
        ),
      ),
    );
  }
}

class CampaignPage extends ConsumerWidget {
  const CampaignPage(this.id, {super.key});
  final String id;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final copy = Copy.of(context);
    return Scaffold(
      appBar: AppBar(title: Text(copy['charity'])),
      body: ref
          .watch(campaignProvider(id))
          .when(
            loading: () => const Center(child: CircularProgressIndicator()),
            error: (_, _) => Center(
              child: TextButton(
                onPressed: () => ref.invalidate(campaignProvider(id)),
                child: Text(copy['retry']),
              ),
            ),
            data: (campaign) {
              final fund = Map<String, dynamic>.from(campaign['fund'] as Map);
              final deadline = DateTime.parse(campaign['deadline'] as String);
              final days = math.max(
                0,
                (deadline.difference(DateTime.now()).inMinutes / 1440).ceil(),
              );
              final steps = (campaign['steps'] as List<dynamic>)
                  .map((item) => (item as Map)['step'])
                  .toSet();
              final summary = campaign['closingSummary'] as Map?;
              final overshoot = summary?['overshootTiyin'] as String? ?? '0';
              final collecting =
                  campaign['state'] == 'COLLECTING' &&
                  deadline.isAfter(DateTime.now());
              return ListView(
                padding: const EdgeInsets.all(20),
                children: [
                  Text(
                    campaign['title'] as String,
                    style: Theme.of(context).textTheme.headlineMedium,
                  ),
                  if ((campaign['displayName'] as String?)
                      case final String name)
                    Text(name),
                  if (campaign['state'] == 'ANNOUNCED') Text(copy['announced']),
                  const SizedBox(height: 12),
                  Text(campaign['purpose'] as String),
                  const SizedBox(height: 12),
                  Text(
                    '${copy['collected']} ${copy.money(campaign['collectedTiyin'] as String)}',
                  ),
                  Text(
                    '${copy['target']} ${copy.money(campaign['targetTiyin'] as String)}',
                  ),
                  LinearProgressIndicator(
                    value:
                        (BigInt.parse(campaign['collectedTiyin'] as String) /
                                BigInt.parse(campaign['targetTiyin'] as String))
                            .clamp(0.0, 1.0)
                            .toDouble(),
                    semanticsLabel: copy['collected'],
                  ),
                  Text('${copy['days']} $days'),
                  Text(
                    '${copy['deadline']} ${MaterialLocalizations.of(context).formatMediumDate(deadline.toLocal())}',
                  ),
                  const SizedBox(height: 12),
                  Text(
                    copy['verified'],
                    style: Theme.of(context).textTheme.titleMedium,
                  ),
                  Wrap(
                    spacing: 6,
                    children: [
                      for (var step = 1; step <= 5; step++)
                        Chip(
                          label: Text('$step'),
                          avatar: Icon(
                            steps.contains(step) ? Icons.check : Icons.remove,
                          ),
                        ),
                    ],
                  ),
                  Text(
                    copy['fund'],
                    style: Theme.of(context).textTheme.titleLarge,
                  ),
                  Text(fund['name'] as String),
                  Text('${copy['account']} ${fund['bankAccount']}'),
                  Text('${copy['contact']} ${fund['contacts']}'),
                  if (collecting)
                    FilledButton(
                      onPressed: () => context.push('/campaign/$id/donate'),
                      child: Text(copy['donate']),
                    ),
                  const SizedBox(height: 20),
                  Text(
                    copy['reports'],
                    style: Theme.of(context).textTheme.titleLarge,
                  ),
                  if (summary != null) ...[
                    Text(
                      '${copy['collected']} ${copy.money(summary['totalTiyin'] as String)}',
                    ),
                    Text(
                      '${copy['zakat']} ${copy.money(summary['zakatTiyin'] as String)}',
                    ),
                    if (BigInt.parse(overshoot) > BigInt.zero)
                      Text('${copy['overshoot']} ${copy.money(overshoot)}'),
                  ],
                  ...ref
                      .watch(reportProvider(id))
                      .when(
                        loading: () => [const LinearProgressIndicator()],
                        error: (_, _) => [
                          TextButton(
                            onPressed: () => ref.invalidate(reportProvider(id)),
                            child: Text(copy['retry']),
                          ),
                        ],
                        data: (reports) => reports.isEmpty && summary == null
                            ? [Text(copy['empty'])]
                            : [
                                for (final item in reports)
                                  ListTile(
                                    title: Text(
                                      copy[(item as Map)['type'] as String],
                                    ),
                                    subtitle: Text(item['text'] as String),
                                    trailing: item['hasAttachment'] == true
                                        ? IconButton(
                                            tooltip: copy['openAttachment'],
                                            icon: const Icon(Icons.download),
                                            onPressed: () async {
                                              try {
                                                final response = await ref
                                                    .read(apiProvider)
                                                    .get<Json>(
                                                      '/reports/${item['id']}/attachment',
                                                      cacheable: false,
                                                    );
                                                await launchUrl(
                                                  Uri.parse(
                                                    response['url'] as String,
                                                  ),
                                                  mode: LaunchMode
                                                      .externalApplication,
                                                );
                                              } catch (_) {
                                                if (context.mounted) {
                                                  ScaffoldMessenger.of(
                                                    context,
                                                  ).showSnackBar(
                                                    SnackBar(
                                                      content: Text(
                                                        copy['error'],
                                                      ),
                                                    ),
                                                  );
                                                }
                                              }
                                            },
                                          )
                                        : null,
                                  ),
                              ],
                      ),
                ],
              );
            },
          ),
    );
  }
}

class DonatePage extends ConsumerStatefulWidget {
  const DonatePage(this.id, {this.fitrAmount, this.groupId, super.key});
  final String id;
  final String? fitrAmount;
  final String? groupId;

  @override
  ConsumerState<DonatePage> createState() => _DonatePageState();
}

class _DonatePageState extends ConsumerState<DonatePage> {
  late final amount = TextEditingController();
  String type = 'SADAQA';
  bool anonymous = true;
  bool busy = false;
  String? error;

  @override
  void initState() {
    super.initState();
    final preset = widget.fitrAmount ?? '';
    if (!RegExp(r'^\d{1,16}$').hasMatch(preset)) return;
    final tiyin = BigInt.parse(preset);
    if (tiyin < BigInt.from(100000)) return;
    final units = BigInt.from(100);
    final fraction = (tiyin % units).toString().padLeft(2, '0');
    amount.text = '${tiyin ~/ units}.$fraction';
    type = 'FITR';
  }

  @override
  void dispose() {
    amount.dispose();
    super.dispose();
  }

  Future<void> donate(Copy copy, BigInt? bakeryPrice) async {
    setState(() {
      error = null;
      busy = true;
    });
    try {
      final BigInt tiyin;
      if (bakeryPrice == null) {
        tiyin = somToTiyin(amount.text);
      } else {
        final quantity = int.tryParse(amount.text.trim());
        if (quantity == null || quantity < 1) throw const FormatException();
        tiyin = bakeryPrice * BigInt.from(quantity);
        if (tiyin.toString().length > 16) throw const FormatException();
      }
      if (tiyin < BigInt.from(100000)) throw const FormatException();
      final api = ref.read(apiProvider);
      final groupId = widget.groupId;
      final response = await api.post(
        groupId == null ? '/donations' : '/donation-groups/$groupId/donations',
        {
          'campaignId': widget.id,
          'type': bakeryPrice == null ? type : 'SADAQA',
          'anonymous': anonymous,
          'amountTiyin': '$tiyin',
        },
        withSession: true,
      );
      final url = api.paymentUri(response['paymentUrl'] as String, copy.tag);
      if (!await launchUrl(url, mode: LaunchMode.externalApplication)) {
        throw StateError('launch');
      }
      if (mounted) {
        ref.invalidate(campaignProvider(widget.id));
        context.pop();
      }
    } on FormatException {
      if (mounted) {
        setState(
          () => error = bakeryPrice == null ? 'minimum' : 'bakeryQuantityError',
        );
      }
    } catch (_) {
      if (mounted) setState(() => error = 'error');
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final copy = Copy.of(context);
    final campaign = ref.watch(campaignProvider(widget.id)).valueOrNull;
    final eligible = campaign?['zakatEligible'] == true;
    final bakery = campaign?['bakeryOffer'] as Json?;
    final bakeryPrice = bakery == null
        ? null
        : BigInt.parse(bakery['unitPriceTiyin'] as String);
    final message = error;
    return Scaffold(
      appBar: AppBar(title: Text(copy['donate'])),
      body: ListView(
        padding: const EdgeInsets.all(20),
        children: [
          TextField(
            controller: amount,
            keyboardType: TextInputType.numberWithOptions(
              decimal: bakeryPrice == null,
            ),
            maxLength: bakeryPrice == null ? null : 6,
            decoration: InputDecoration(
              labelText:
                  copy[bakeryPrice == null ? 'amount' : 'bakeryQuantity'],
            ),
          ),
          const SizedBox(height: 12),
          if (bakeryPrice != null)
            Text('${copy['bakeryUnitPrice']} ${copy.money('$bakeryPrice')}')
          else
            DropdownButtonFormField<String>(
              initialValue: type,
              decoration: InputDecoration(labelText: copy['donationType']),
              items: [
                for (final option in donationTypes.where(
                  (item) => item != 'ZAKAT' || eligible,
                ))
                  DropdownMenuItem(value: option, child: Text(copy[option])),
              ],
              onChanged: (value) => setState(() => type = value ?? type),
            ),
          SwitchListTile(
            title: Text(copy['anonymous']),
            value: anonymous,
            onChanged: (value) => setState(() => anonymous = value),
          ),
          FilledButton(
            onPressed: busy || campaign?['state'] != 'COLLECTING'
                ? null
                : () => donate(copy, bakeryPrice),
            child: Text(copy['donate']),
          ),
          if (message != null) Text(copy[message]),
        ],
      ),
    );
  }
}
