import 'package:dio/dio.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/api.dart';
import '../../core/i18n.dart';
import 'calculation.dart';

const fields = [
  'cash',
  'bank',
  'gold',
  'silver',
  'goods',
  'receivables',
  'debts',
];

class ZakatPage extends ConsumerStatefulWidget {
  const ZakatPage({super.key});
  @override
  ConsumerState<ZakatPage> createState() => _ZakatPageState();
}

class _ZakatPageState extends ConsumerState<ZakatPage> {
  final controller = {
    for (final field in fields) field: TextEditingController(),
  };
  Nisab mode = Nisab.lower;
  Json? result;
  String? error;
  bool busy = false;
  bool offline = false;

  @override
  void dispose() {
    for (final field in controller.values) {
      field.dispose();
    }
    super.dispose();
  }

  String input(String key) =>
      controller[key]!.text.trim().isEmpty ? '0' : controller[key]!.text.trim();

  Future<void> calculate() async {
    setState(() {
      error = null;
      busy = true;
      result = null;
      offline = false;
    });
    final selected = mode;
    try {
      final cash = somToTiyin(input('cash'));
      final bank = somToTiyin(input('bank'));
      final gold = input('gold');
      final silver = input('silver');
      final goods = somToTiyin(input('goods'));
      final receivables = somToTiyin(input('receivables'));
      final debts = somToTiyin(input('debts'));
      metalValue(gold, BigInt.one);
      metalValue(silver, BigInt.one);
      final api = ref.read(apiProvider);
      Json response;
      bool local = false;
      try {
        response = await api.post('/zakat/calculate', {
          'cashTiyin': '$cash',
          'bankTiyin': '$bank',
          'goldGrams': gold,
          'silverGrams': silver,
          'tradeGoodsTiyin': '$goods',
          'receivablesTiyin': '$receivables',
          'debtsDueTiyin': '$debts',
          'mode': selected.wireValue,
        });
        await api.cache.put('metal-prices', response['prices']);
      } on DioException catch (failure) {
        if (failure.response != null) rethrow;
        local = true;
        final raw = api.cache.get('metal-prices');
        final cached = raw is Map ? Map<String, dynamic>.from(raw) : null;
        final asOf = DateTime.tryParse(cached?['asOf'] as String? ?? '');
        final age = asOf == null ? null : DateTime.now().difference(asOf);
        final fresh =
            age != null && !age.isNegative && age < const Duration(hours: 24);
        final prices = fresh && (!kReleaseMode || cached?['source'] != 'mock')
            ? cached
            : null;
        if (kReleaseMode && prices == null) rethrow;
        final estimate =
            prices ??
            {
              'goldPriceTiyinPerGram': '100000000',
              'silverPriceTiyinPerGram': '1500000',
              'source': 'mock',
            };
        response = calculateZakat(
          cashTiyin: cash,
          bankTiyin: bank,
          goldGrams: gold,
          silverGrams: silver,
          tradeGoodsTiyin: goods,
          receivablesTiyin: receivables,
          debtsDueTiyin: debts,
          goldPriceTiyinPerGram: BigInt.parse(
            estimate['goldPriceTiyinPerGram'] as String,
          ),
          silverPriceTiyinPerGram: BigInt.parse(
            estimate['silverPriceTiyinPerGram'] as String,
          ),
          mode: selected,
        );
        response['prices'] = estimate;
      }
      if (mounted) {
        setState(() {
          result = response;
          offline = local;
        });
      }
    } on FormatException {
      if (mounted) setState(() => error = 'invalid');
    } catch (_) {
      if (mounted) setState(() => error = 'error');
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final copy = Copy.of(context);
    final data = result;
    final message = error;
    return Scaffold(
      appBar: AppBar(title: Text(copy['zakat'])),
      body: ListView(
        padding: const EdgeInsets.all(20),
        children: [
          for (final field in fields)
            Padding(
              padding: const EdgeInsets.only(bottom: 12),
              child: TextField(
                controller: controller[field],
                keyboardType: const TextInputType.numberWithOptions(
                  decimal: true,
                ),
                decoration: InputDecoration(labelText: copy[field]),
              ),
            ),
          DropdownButtonFormField<Nisab>(
            initialValue: mode,
            decoration: InputDecoration(labelText: copy['nisab']),
            items: [
              for (final option in Nisab.values)
                DropdownMenuItem(
                  value: option,
                  child: Text(copy[option.wireValue]),
                ),
            ],
            onChanged: (value) {
              if (value != null) setState(() => mode = value);
            },
          ),
          const SizedBox(height: 12),
          FilledButton(
            onPressed: busy ? null : calculate,
            child: Text(copy['calculate']),
          ),
          if (message != null) Text(copy[message]),
          if (data != null) ...[
            const Divider(),
            if (offline) Text(copy['offline']),
            if ((data['prices'] as Json?)?['source'] == 'mock')
              Text(copy['mockPrices']),
            ListTile(
              title: Text(copy['wealth']),
              trailing: Text(
                copy.money(data['zakatableWealthTiyin'] as String),
              ),
            ),
            ListTile(
              title: Text(copy['nisab']),
              trailing: Text(copy.money(data['nisabTiyin'] as String)),
            ),
            ListTile(
              title: Text(copy['due']),
              trailing: Text(copy.money(data['zakatDueTiyin'] as String)),
            ),
          ],
        ],
      ),
    );
  }
}
