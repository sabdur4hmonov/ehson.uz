import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../core/api.dart';
import '../../core/i18n.dart';
import '../../core/regions.dart';
import '../settings/settings_page.dart';

const naturaCategories = [
  'CLOTHING',
  'FOOD',
  'APPLIANCES',
  'BOOKS',
  'HOUSEHOLD',
];
const naturaUnits = ['ITEM', 'PACK', 'KILOGRAM'];

final naturaCatalog = FutureProvider.autoDispose<List<Json>>((ref) async {
  final response = await ref
      .watch(apiProvider)
      .get<List<dynamic>>('/natura/listings', cacheable: false);
  return response.cast<Json>();
});

final naturaWorkspace = FutureProvider.autoDispose((ref) async {
  final api = ref.watch(apiProvider);
  final listings = await api.privateGet<List<dynamic>>('/natura/mine');
  final deliveries = await api.privateGet<List<dynamic>>('/natura/deliveries');
  return (listings: listings.cast<Json>(), deliveries: deliveries.cast<Json>());
});

class NaturaPage extends ConsumerStatefulWidget {
  const NaturaPage({super.key});

  @override
  ConsumerState<NaturaPage> createState() => _NaturaPageState();
}

class _NaturaPageState extends ConsumerState<NaturaPage> {
  bool busy = false;

  void refresh() {
    ref.invalidate(naturaCatalog);
    if (ref.read(signedIn)) ref.invalidate(naturaWorkspace);
  }

  Future<void> run(Future<void> Function(Api) action) async {
    if (busy) return;
    setState(() => busy = true);
    try {
      await action(ref.read(apiProvider));
      if (mounted) refresh();
    } catch (error) {
      if (!mounted) return;
      final data = error is DioException ? error.response?.data : null;
      final code = data is Map ? data['code'] : null;
      final label = switch (code) {
        'NATURA_CODE_INVALID' => 'naturaInvalidCode',
        'IDENTITY_UNVERIFIED' => 'naturaMyId',
        _ => 'error',
      };
      ScaffoldMessenger.of(
        context,
      ).showSnackBar(SnackBar(content: Text(Copy.of(context)[label])));
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  Future<void> listing(String direction) => run((api) async {
    final values = await api.privateGet<List<dynamic>>('/natura/funds');
    if (!mounted) return;
    final data = await showDialog<Json>(
      context: context,
      builder: (context) =>
          _NaturaListingDialog(direction, values.cast<Json>()),
    );
    if (data != null && mounted) {
      await api.post('/natura/listings', data, withSession: true);
    }
  });

  Future<void> scanCode(Json delivery) async {
    var typed = '';
    final copy = Copy.of(context);
    final result = await showDialog<String>(
      context: context,
      builder: (context) => AlertDialog(
        title: Text(copy['naturaCode']),
        content: TextField(
          maxLength: 12,
          autofocus: true,
          autocorrect: false,
          enableSuggestions: false,
          onChanged: (value) => typed = value.trim(),
          onSubmitted: (value) => Navigator.pop(context, value.trim()),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(context),
            child: Text(MaterialLocalizations.of(context).cancelButtonLabel),
          ),
          FilledButton(
            onPressed: () => Navigator.pop(context, typed),
            child: Text(MaterialLocalizations.of(context).okButtonLabel),
          ),
        ],
      ),
    );
    if (!mounted || result == null) return;
    if (!RegExp(r'^[a-fA-F0-9]{12}$').hasMatch(result)) {
      ScaffoldMessenger.of(
        context,
      ).showSnackBar(SnackBar(content: Text(copy['naturaInvalidCode'])));
      return;
    }
    await run((api) async {
      final step = delivery['state'] == 'ASSIGNED' ? 'pickup' : 'dropoff';
      await api.post('/natura/deliveries/${delivery['id']}/$step', {
        'code': result,
      }, withSession: true);
    });
  }

  @override
  Widget build(BuildContext context) {
    final copy = Copy.of(context);
    final signed = ref.watch(signedIn);
    return Scaffold(
      appBar: AppBar(title: Text(copy['natura'])),
      body: RefreshIndicator(
        onRefresh: () async {
          refresh();
          await ref.read(naturaCatalog.future);
        },
        child: ListView(
          padding: const EdgeInsets.all(20),
          children: [
            if (signed)
              Wrap(
                spacing: 8,
                children: [
                  FilledButton(
                    onPressed: busy ? null : () => listing('OFFER'),
                    child: Text(copy['naturaPostOffer']),
                  ),
                  OutlinedButton(
                    onPressed: busy ? null : () => listing('REQUEST'),
                    child: Text(copy['naturaPostRequest']),
                  ),
                ],
              )
            else
              TextButton(
                onPressed: () => context.push('/login'),
                child: Text(copy['signIn']),
              ),
            if (busy) const LinearProgressIndicator(),
            if (signed)
              ...ref
                  .watch(naturaWorkspace)
                  .when(
                    loading: () => [const LinearProgressIndicator()],
                    error: (_, _) => [
                      TextButton(
                        onPressed: refresh,
                        child: Text(copy['retry']),
                      ),
                    ],
                    data: (workspace) => [
                      if (workspace.deliveries.isNotEmpty) ...[
                        heading(copy['naturaDeliveries']),
                        for (final item in workspace.deliveries)
                          deliveryCard(copy, item),
                      ],
                      if (workspace.listings.isNotEmpty) ...[
                        heading(copy['naturaMine']),
                        for (final item in workspace.listings)
                          listingTile(copy, item, owned: true),
                      ],
                    ],
                  ),
            heading(copy['naturaListings']),
            ...ref
                .watch(naturaCatalog)
                .when(
                  loading: () => [const CircularProgressIndicator()],
                  error: (_, _) => [
                    TextButton(onPressed: refresh, child: Text(copy['retry'])),
                  ],
                  data: (items) => [
                    if (items.isEmpty) Text(copy['empty']),
                    for (final item in items) listingTile(copy, item),
                  ],
                ),
          ],
        ),
      ),
    );
  }

  Widget heading(String label) => Padding(
    padding: const EdgeInsets.only(top: 16, bottom: 6),
    child: Text(label, style: Theme.of(context).textTheme.titleLarge),
  );

  Widget listingTile(Copy copy, Json item, {bool owned = false}) {
    final members = item['fund'] as Json;
    final quantity =
        (item['quantity'] as int) - (item['reservedQuantity'] as int);
    final state = item['state'] as String?;
    return ListTile(
      contentPadding: EdgeInsets.zero,
      title: Text(item['itemName'] as String),
      subtitle: Text(
        '${copy['natura${item['direction']}']} · $quantity ${copy['natura${item['unit']}']}\n'
        '${copy['sponsorRegion_${item['region']}']} · ${members['name']}'
        '${state == null ? '' : ' · ${copy['natura$state']}'}',
      ),
      trailing: owned && ['SUBMITTED', 'PUBLISHED'].contains(state)
          ? TextButton(
              onPressed: busy
                  ? null
                  : () => run((api) async {
                      await api.post(
                        '/natura/listings/${item['id']}/withdraw',
                        {},
                        withSession: true,
                      );
                    }),
              child: Text(copy['naturaWithdraw']),
            )
          : null,
    );
  }

  Widget deliveryCard(Copy copy, Json item) {
    final code = item['handoverCode'] as String?;
    final pickup = item['pickupSite'] as String?;
    final destination = item['deliverySite'] as String?;
    final state = item['state'] as String;
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(12),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              '${item['itemName']} · ${item['quantity']} ${copy['natura${item['unit']}']}',
            ),
            Text(copy['natura$state']),
            if (pickup != null) Text('${copy['naturaPickupSite']} · $pickup'),
            if (destination != null)
              Text('${copy['naturaDeliverySite']} · $destination'),
            if (code != null) ...[
              Text(copy['naturaShowCode']),
              SelectableText(code),
              TextButton(
                onPressed: () => Clipboard.setData(ClipboardData(text: code)),
                child: Text(copy['naturaCopyCode']),
              ),
            ],
            if (item['role'] == 'VOLUNTEER' &&
                ['ASSIGNED', 'PICKED_UP'].contains(state))
              FilledButton(
                onPressed: busy ? null : () => scanCode(item),
                child: Text(
                  copy[state == 'ASSIGNED'
                      ? 'naturaPickedUp'
                      : 'naturaDroppedOff'],
                ),
              ),
          ],
        ),
      ),
    );
  }
}

class _NaturaListingDialog extends StatefulWidget {
  const _NaturaListingDialog(this.direction, this.funds);
  final String direction;
  final List<Json> funds;

  @override
  State<_NaturaListingDialog> createState() => _NaturaListingDialogState();
}

class _NaturaListingDialogState extends State<_NaturaListingDialog> {
  String name = '';
  int? quantity;
  String unit = 'ITEM';
  String? category;
  String? region;
  late String? fundId = widget.funds.length == 1
      ? widget.funds.first['id'] as String
      : null;

  @override
  Widget build(BuildContext context) {
    final copy = Copy.of(context);
    final valid =
        name.length >= 3 &&
        quantity != null &&
        quantity! >= 1 &&
        quantity! <= 100000 &&
        category != null &&
        region != null &&
        fundId != null;
    return AlertDialog(
      title: Text(
        copy[widget.direction == 'OFFER'
            ? 'naturaPostOffer'
            : 'naturaPostRequest'],
      ),
      content: SingleChildScrollView(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Text(copy['naturaReviewNotice']),
            const SizedBox(height: 8),
            TextField(
              maxLength: 120,
              decoration: InputDecoration(labelText: copy['naturaItem']),
              onChanged: (value) => setState(() => name = value.trim()),
            ),
            choice(
              copy['category'],
              category,
              naturaCategories.map((item) => (item, copy['natura$item'])),
              (value) => setState(() => category = value),
            ),
            choice(
              copy['region'],
              region,
              ehsonRegions.map((item) => (item, copy['sponsorRegion_$item'])),
              (value) => setState(() => region = value),
            ),
            choice(
              copy['naturaFund'],
              fundId,
              widget.funds.map(
                (item) => (item['id'] as String, item['name'] as String),
              ),
              (value) => setState(() => fundId = value),
            ),
            choice(
              copy['naturaUnit'],
              unit,
              naturaUnits.map((item) => (item, copy['natura$item'])),
              (value) => setState(() => unit = value ?? 'ITEM'),
            ),
            TextField(
              maxLength: 6,
              keyboardType: TextInputType.number,
              decoration: InputDecoration(labelText: copy['naturaQuantity']),
              onChanged: (value) =>
                  setState(() => quantity = int.tryParse(value)),
            ),
          ],
        ),
      ),
      actions: [
        TextButton(
          onPressed: () => Navigator.pop(context),
          child: Text(MaterialLocalizations.of(context).cancelButtonLabel),
        ),
        FilledButton(
          onPressed: !valid
              ? null
              : () => Navigator.pop(context, {
                  'direction': widget.direction,
                  'itemName': name,
                  'quantity': quantity,
                  'unit': unit,
                  'category': category,
                  'region': region,
                  'fundId': fundId,
                }),
          child: Text(copy['naturaSend']),
        ),
      ],
    );
  }

  Widget choice(
    String label,
    String? initial,
    Iterable<(String, String)> options,
    ValueChanged<String?> change,
  ) => Padding(
    padding: const EdgeInsets.only(bottom: 8),
    child: DropdownButtonFormField<String>(
      isExpanded: true,
      initialValue: initial,
      decoration: InputDecoration(labelText: label),
      items: [
        for (final (id, title) in options)
          DropdownMenuItem(
            value: id,
            child: Text(title, overflow: TextOverflow.ellipsis),
          ),
      ],
      onChanged: change,
    ),
  );
}
