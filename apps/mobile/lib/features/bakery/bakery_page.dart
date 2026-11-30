import 'dart:async';

import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:mobile_scanner/mobile_scanner.dart';
import 'package:qr_flutter/qr_flutter.dart';

import '../../core/api.dart';
import '../../core/i18n.dart';
import '../settings/settings_page.dart';

final bakeryOffers = FutureProvider.autoDispose<List<Json>>((ref) async {
  final value = await ref
      .watch(apiProvider)
      .get<List<dynamic>>('/bakery/offers', cacheable: false);
  return value.cast<Json>();
});

final bakeryOperator = FutureProvider.autoDispose<bool>((ref) async {
  if (!ref.watch(signedIn)) return false;
  final result = await ref
      .watch(apiProvider)
      .privateGet<Json>('/bakery/operator');
  return result['canScan'] == true;
});

final _voucherPattern = RegExp(r'^[A-Za-z0-9_-]{32}$');

class BakeryPage extends ConsumerStatefulWidget {
  const BakeryPage({super.key});

  @override
  ConsumerState<BakeryPage> createState() => _BakeryPageState();
}

class _BakeryPageState extends ConsumerState<BakeryPage> {
  bool busy = false;

  Future<void> run(Future<void> Function(Api) action) async {
    if (busy) return;
    if (!ref.read(signedIn)) {
      await context.push('/login');
      return;
    }
    setState(() => busy = true);
    try {
      await action(ref.read(apiProvider));
    } catch (error) {
      if (!mounted) return;
      final body = error is DioException ? error.response?.data : null;
      final code = body is Map ? body['code'] : null;
      final label = switch (code) {
        'BAKERY_OUT_OF_STOCK' => 'bakeryNoStock',
        'BAKERY_ALREADY_REDEEMED' ||
        'BAKERY_VOUCHER_UNAVAILABLE' ||
        'BAKERY_VOUCHER_NOT_FOUND' => 'bakeryInvalidVoucher',
        _ => 'error',
      };
      ScaffoldMessenger.of(
        context,
      ).showSnackBar(SnackBar(content: Text(Copy.of(context)[label])));
    } finally {
      if (mounted) {
        setState(() => busy = false);
        ref.invalidate(bakeryOffers);
      }
    }
  }

  Future<void> claim(String id) => run((api) async {
    final data = await api.post(
      '/bakery/offers/$id/claim',
      {},
      withSession: true,
    );
    if (!mounted || !ref.read(signedIn)) return;
    final copy = Copy.of(context);
    final code = data['code'] as String;
    final expiresAt = DateTime.parse(data['expiresAt'] as String).toLocal();
    await showDialog<void>(
      context: context,
      builder: (dialog) => AlertDialog(
        title: Text(copy['bakeryVoucher']),
        content: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Text(copy['bakeryShowToPartner']),
            QrImageView(
              data: code,
              size: 192,
              backgroundColor: Colors.white,
              semanticsLabel: copy['bakeryVoucher'],
            ),
            SelectableText(code),
            Text('${copy['bakeryExpires']} ${timeLabel(expiresAt)}'),
          ],
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(dialog),
            child: Text(MaterialLocalizations.of(dialog).closeButtonLabel),
          ),
        ],
      ),
    );
  });

  Future<void> scan() async {
    final code = await Navigator.of(
      context,
    ).push<String>(MaterialPageRoute(builder: (_) => const _BakeryScanner()));
    if (mounted && code != null) await redeem(code);
  }

  Future<void> redeem(String code) async {
    if (!_voucherPattern.hasMatch(code)) return;
    final copy = Copy.of(context);
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (dialog) => AlertDialog(
        title: Text(copy['bakeryConfirmRedeem']),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(dialog, false),
            child: Text(MaterialLocalizations.of(dialog).cancelButtonLabel),
          ),
          FilledButton(
            onPressed: () => Navigator.pop(dialog, true),
            child: Text(copy['bakeryRedeem']),
          ),
        ],
      ),
    );
    if (!mounted || confirmed != true) return;
    await run((api) async {
      final result = await api.post('/bakery/redeem', {
        'code': code,
      }, withSession: true);
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text('${copy['bakeryDelivered']} · ${result['itemName']}'),
        ),
      );
    });
  }

  Future<void> enterCode() async {
    var input = '';
    final copy = Copy.of(context);
    final code = await showDialog<String>(
      context: context,
      builder: (dialog) => AlertDialog(
        title: Text(copy['bakeryEnterCode']),
        content: TextField(
          maxLength: 32,
          autofocus: true,
          autocorrect: false,
          enableSuggestions: false,
          onChanged: (value) => input = value.trim(),
          onSubmitted: (value) => Navigator.pop(dialog, value.trim()),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(dialog, input),
            child: Text(MaterialLocalizations.of(dialog).okButtonLabel),
          ),
        ],
      ),
    );
    if (!mounted || code == null) return;
    if (_voucherPattern.hasMatch(code)) {
      await redeem(code);
    } else {
      ScaffoldMessenger.of(
        context,
      ).showSnackBar(SnackBar(content: Text(copy['bakeryInvalidVoucher'])));
    }
  }

  @override
  Widget build(BuildContext context) {
    final copy = Copy.of(context);
    final canScan = ref.watch(bakeryOperator).valueOrNull ?? false;
    return Scaffold(
      appBar: AppBar(title: Text(copy['bakery'])),
      body: RefreshIndicator(
        onRefresh: () async {
          ref.invalidate(bakeryOperator);
          ref.invalidate(bakeryOffers);
          await ref.read(bakeryOffers.future);
        },
        child: ListView(
          padding: const EdgeInsets.all(20),
          children: [
            if (canScan)
              Wrap(
                spacing: 8,
                children: [
                  FilledButton.icon(
                    onPressed: busy ? null : scan,
                    icon: const Icon(Icons.qr_code_scanner),
                    label: Text(copy['bakeryScan']),
                  ),
                  OutlinedButton(
                    onPressed: busy ? null : enterCode,
                    child: Text(copy['bakeryEnterCode']),
                  ),
                ],
              ),
            ...ref
                .watch(bakeryOffers)
                .when(
                  loading: () => [
                    const Center(child: CircularProgressIndicator()),
                  ],
                  error: (_, _) => [
                    TextButton(
                      onPressed: () => ref.invalidate(bakeryOffers),
                      child: Text(copy['retry']),
                    ),
                  ],
                  data: (offers) => [
                    if (offers.isEmpty) Text(copy['empty']),
                    for (final offer in offers)
                      Card(
                        child: Padding(
                          padding: const EdgeInsets.all(16),
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(
                                offer['itemName'] as String,
                                style: Theme.of(context).textTheme.titleLarge,
                              ),
                              Text('${offer['bakery']} · ${offer['region']}'),
                              Text(
                                copy.money(offer['unitPriceTiyin'] as String),
                              ),
                              if (offer['collecting'] == true)
                                TextButton(
                                  onPressed: () => context.push(
                                    '/campaign/${offer['campaignId']}/donate',
                                  ),
                                  child: Text(copy['donate']),
                                ),
                              if (offer['redeemable'] == true) ...[
                                Text(
                                  '${copy['bakeryRemaining']} ${offer['remaining']}',
                                ),
                                FilledButton(
                                  onPressed: busy
                                      ? null
                                      : () => claim(offer['id'] as String),
                                  child: Text(copy['bakeryGetVoucher']),
                                ),
                              ],
                            ],
                          ),
                        ),
                      ),
                  ],
                ),
          ],
        ),
      ),
    );
  }
}

class _BakeryScanner extends StatefulWidget {
  const _BakeryScanner();

  @override
  State<_BakeryScanner> createState() => _BakeryScannerState();
}

class _BakeryScannerState extends State<_BakeryScanner> {
  final controller = MobileScannerController(formats: [BarcodeFormat.qrCode]);
  bool done = false;

  @override
  void dispose() {
    unawaited(controller.dispose());
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final copy = Copy.of(context);
    return Scaffold(
      appBar: AppBar(title: Text(copy['bakeryScan'])),
      body: MobileScanner(
        controller: controller,
        errorBuilder: (_, _) => Center(child: Text(copy['bakeryCameraError'])),
        onDetect: (capture) {
          if (done || !mounted) return;
          for (final barcode in capture.barcodes) {
            final code = barcode.rawValue;
            if (code != null && _voucherPattern.hasMatch(code)) {
              done = true;
              Navigator.pop(context, code);
              return;
            }
          }
        },
      ),
    );
  }
}
