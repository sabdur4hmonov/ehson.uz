import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/api.dart';
import '../../core/i18n.dart';
import '../zakat/calculation.dart';

const _siblings = [
  'fullBrothers',
  'fullSisters',
  'paternalBrothers',
  'paternalSisters',
  'maternalBrothers',
  'maternalSisters',
];

class InheritancePage extends ConsumerStatefulWidget {
  const InheritancePage({super.key});

  @override
  ConsumerState<InheritancePage> createState() => _InheritancePageState();
}

class _InheritancePageState extends ConsumerState<InheritancePage> {
  final estate = TextEditingController();
  final counts = <String, int>{};
  String spouse = 'none';
  bool father = false;
  bool mother = false;
  bool otherHeirs = false;
  bool busy = false;
  String? failure;
  Json? result;

  @override
  void dispose() {
    estate.dispose();
    super.dispose();
  }

  Future<void> calculate() async {
    if (busy) return;
    setState(() {
      busy = true;
      failure = null;
      result = null;
    });
    try {
      final amount = somToTiyin(estate.text);
      if (amount <= BigInt.zero || amount.toString().length > 16) {
        throw const FormatException();
      }
      final wives = spouse == 'wives' ? (counts['wives'] ?? 1) : 0;
      if (spouse == 'wives' && (wives < 1 || wives > 4)) {
        throw const FormatException();
      }
      final estimate = await ref.read(apiProvider).post(
        '/inheritance/calculate',
        {
          'netEstateTiyin': '$amount',
          'heirs': {
            ...counts,
            if (spouse == 'husband') 'husband': 1,
            'wives': wives,
            if (father) 'father': 1,
            if (mother) 'mother': 1,
          },
          'otherHeirs': otherHeirs,
        },
      );
      if (!mounted) return;
      setState(() {
        if (estimate['ok'] == true) {
          result = estimate;
        } else {
          failure = estimate['error'] == 'INHERITANCE_REVIEW_REQUIRED'
              ? 'inheritanceExpertRequired'
              : 'inheritanceInvalid';
        }
      });
    } on FormatException {
      if (mounted) setState(() => failure = 'inheritanceInvalid');
    } catch (_) {
      if (mounted) setState(() => failure = 'error');
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  void edit(VoidCallback update) {
    setState(() {
      update();
      result = null;
      failure = null;
    });
  }

  Widget countField(Copy copy, String heir) => Padding(
    padding: const EdgeInsets.only(bottom: 8),
    child: TextFormField(
      key: ValueKey(heir),
      initialValue: '${counts[heir] ?? (heir == 'wives' ? 1 : 0)}',
      enabled: !busy,
      maxLength: 3,
      inputFormatters: [FilteringTextInputFormatter.digitsOnly],
      keyboardType: TextInputType.number,
      decoration: InputDecoration(
        labelText: copy['inheritance_$heir'],
        counterText: '',
      ),
      onChanged: (value) => edit(() => counts[heir] = int.tryParse(value) ?? 0),
    ),
  );

  @override
  Widget build(BuildContext context) {
    final copy = Copy.of(context);
    final estimate = result;
    return Scaffold(
      appBar: AppBar(title: Text(copy['inheritance'])),
      body: ListView(
        padding: const EdgeInsets.all(20),
        children: [
          Align(
            alignment: AlignmentDirectional.centerStart,
            child: Chip(label: Text(copy['inheritancePending'])),
          ),
          Text(copy['inheritanceScope']),
          const SizedBox(height: 12),
          TextField(
            controller: estate,
            enabled: !busy,
            onChanged: (_) => edit(() {}),
            keyboardType: const TextInputType.numberWithOptions(decimal: true),
            decoration: InputDecoration(
              labelText: copy['inheritanceNetEstate'],
            ),
          ),
          const SizedBox(height: 12),
          DropdownButtonFormField<String>(
            initialValue: spouse,
            isExpanded: true,
            decoration: InputDecoration(labelText: copy['inheritanceSpouse']),
            items: [
              for (final item in ['none', 'husband', 'wives'])
                DropdownMenuItem(
                  value: item,
                  child: Text(copy['inheritance_$item']),
                ),
            ],
            onChanged: busy
                ? null
                : (value) => edit(() => spouse = value ?? 'none'),
          ),
          if (spouse == 'wives') ...[
            const SizedBox(height: 8),
            countField(copy, 'wives'),
          ],
          CheckboxListTile(
            contentPadding: EdgeInsets.zero,
            title: Text(copy['inheritance_father']),
            value: father,
            onChanged: busy
                ? null
                : (value) => edit(() => father = value == true),
          ),
          CheckboxListTile(
            contentPadding: EdgeInsets.zero,
            title: Text(copy['inheritance_mother']),
            value: mother,
            onChanged: busy
                ? null
                : (value) => edit(() => mother = value == true),
          ),
          countField(copy, 'sons'),
          countField(copy, 'daughters'),
          ExpansionTile(
            maintainState: true,
            tilePadding: EdgeInsets.zero,
            title: Text(copy['inheritanceSiblings']),
            children: [for (final item in _siblings) countField(copy, item)],
          ),
          CheckboxListTile(
            contentPadding: EdgeInsets.zero,
            title: Text(copy['inheritanceOtherHeirs']),
            value: otherHeirs,
            onChanged: busy
                ? null
                : (value) => edit(() => otherHeirs = value == true),
          ),
          FilledButton(
            onPressed: busy ? null : calculate,
            child: Text(copy['inheritanceCalculate']),
          ),
          if (busy) const LinearProgressIndicator(),
          if (failure != null) Text(copy[failure!]),
          if (estimate != null) ...display(copy, estimate),
        ],
      ),
    );
  }

  List<Widget> display(Copy copy, Json value) {
    final method = value['adjustment'] as String;
    return [
      const Divider(),
      Text(
        copy['inheritanceResult'],
        style: Theme.of(context).textTheme.titleLarge,
      ),
      if (method != 'NONE') Text(copy['inheritance$method']),
      for (final item in (value['heirs'] as List).cast<Json>())
        resultRow(copy, item),
      if (value['requiresExpertReview'] == true)
        ListTile(
          contentPadding: EdgeInsets.zero,
          title: Text(copy['inheritanceUndistributed']),
          subtitle: Text(copy['inheritanceExpertRequired']),
          trailing: Text(copy.money(value['undistributedTiyin'] as String)),
        ),
    ];
  }

  Widget resultRow(Copy copy, Json row) {
    final share = row['share'] as Json;
    final people = row['count'] as int;
    final extra = row['extraTiyinRecipients'] as int;
    return ListTile(
      contentPadding: EdgeInsets.zero,
      title: Text(copy['inheritance_${row['heir']}']),
      subtitle: Text(
        '${share['numerator']}/${share['denominator']}'
        '${people > 1 ? ' · $people × ${copy.money(row['perPersonTiyin'] as String)}' : ''}'
        '${extra > 0 ? '\n${copy['inheritanceExtraTiyin']} $extra' : ''}',
      ),
      trailing: Text(copy.money(row['amountTiyin'] as String)),
    );
  }
}
