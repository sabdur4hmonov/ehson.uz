import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

const latin = Locale.fromSubtags(languageCode: 'uz', scriptCode: 'Latn');
const cyrillic = Locale.fromSubtags(languageCode: 'uz', scriptCode: 'Cyrl');
const russian = Locale('ru');
const supportedLocales = [latin, cyrillic, russian];

class Copy {
  const Copy(this.values, this.tag);
  final Map<String, dynamic> values;
  final String tag;

  static const delegate = _CopyDelegate();
  static Copy of(BuildContext context) =>
      Localizations.of<Copy>(context, Copy)!;
  String operator [](String key) => values[key] as String? ?? key;

  String money(String tiyin) {
    final amount = BigInt.parse(tiyin);
    final whole = (amount ~/ BigInt.from(100)).toString();
    final grouped = whole.replaceAllMapped(
      RegExp(r'\B(?=(\d{3})+(?!\d))'),
      (_) => ' ',
    );
    final cents = amount.remainder(BigInt.from(100)).abs();
    final fraction = cents == BigInt.zero
        ? ''
        : ',${cents.toString().padLeft(2, '0')}';
    final currency = switch (tag) {
      'ru' => 'сум',
      'uz-Cyrl' => 'сўм',
      _ => 'so‘m',
    };
    return '$grouped$fraction $currency';
  }
}

class _CopyDelegate extends LocalizationsDelegate<Copy> {
  const _CopyDelegate();

  @override
  bool isSupported(Locale locale) => ['uz', 'ru'].contains(locale.languageCode);

  @override
  Future<Copy> load(Locale locale) async {
    final tag = locale.languageCode == 'ru'
        ? 'ru'
        : locale.scriptCode == 'Cyrl'
        ? 'uz-Cyrl'
        : 'uz-Latn';
    final json = await rootBundle.loadString('lib/l10n/$tag.arb');
    return Copy(jsonDecode(json) as Map<String, dynamic>, tag);
  }

  @override
  bool shouldReload(covariant _CopyDelegate old) => false;
}

String timeLabel(DateTime date) =>
    '${date.hour.toString().padLeft(2, '0')}:${date.minute.toString().padLeft(2, '0')}';
