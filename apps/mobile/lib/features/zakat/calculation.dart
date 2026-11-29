enum Nisab {
  lower,
  gold,
  silver;

  String get wireValue => name.toUpperCase();
}

BigInt somToTiyin(String value) {
  final input = value.trim().isEmpty ? '0' : value.trim();
  if (!RegExp(r'^\d{1,16}(?:[.,]\d{1,2})?$').hasMatch(input)) {
    throw const FormatException();
  }
  final parts = input.split(RegExp(r'[.,]'));
  return BigInt.parse(parts.first) * BigInt.from(100) +
      BigInt.parse(parts.length == 1 ? '0' : parts[1].padRight(2, '0'));
}

BigInt metalValue(String grams, BigInt price) {
  if (!RegExp(r'^\d{1,12}(?:[.,]\d{1,3})?$').hasMatch(grams)) {
    throw const FormatException();
  }
  final parts = grams.split(RegExp(r'[.,]'));
  final milligrams =
      BigInt.parse(parts.first) * BigInt.from(1000) +
      BigInt.parse(parts.length == 1 ? '0' : parts[1].padRight(3, '0'));
  return milligrams * price ~/ BigInt.from(1000);
}

Map<String, Object> calculateZakat({
  required BigInt cashTiyin,
  required BigInt bankTiyin,
  required String goldGrams,
  required String silverGrams,
  required BigInt tradeGoodsTiyin,
  required BigInt receivablesTiyin,
  required BigInt debtsDueTiyin,
  required BigInt goldPriceTiyinPerGram,
  required BigInt silverPriceTiyinPerGram,
  Nisab mode = Nisab.lower,
}) {
  if ([
        cashTiyin,
        bankTiyin,
        tradeGoodsTiyin,
        receivablesTiyin,
        debtsDueTiyin,
      ].any((value) => value.isNegative) ||
      goldPriceTiyinPerGram <= BigInt.zero ||
      silverPriceTiyinPerGram <= BigInt.zero) {
    throw const FormatException();
  }
  final goldTiyin = metalValue(goldGrams, goldPriceTiyinPerGram);
  final silverTiyin = metalValue(silverGrams, silverPriceTiyinPerGram);
  final goldNisab = BigInt.from(85) * goldPriceTiyinPerGram;
  final silverNisab = BigInt.from(595) * silverPriceTiyinPerGram;
  final threshold = switch (mode) {
    Nisab.gold => goldNisab,
    Nisab.silver => silverNisab,
    Nisab.lower => goldNisab < silverNisab ? goldNisab : silverNisab,
  };
  final net =
      cashTiyin +
      bankTiyin +
      goldTiyin +
      silverTiyin +
      tradeGoodsTiyin +
      receivablesTiyin -
      debtsDueTiyin;
  final wealth = net.isNegative ? BigInt.zero : net;
  final obligatory = wealth >= threshold;
  return {
    'zakatableWealthTiyin': '$wealth',
    'nisabTiyin': '$threshold',
    'isObligatory': obligatory,
    'zakatDueTiyin': obligatory ? '${wealth ~/ BigInt.from(40)}' : '0',
    'mode': mode.wireValue,
    'breakdown': {
      'cashTiyin': '$cashTiyin',
      'bankTiyin': '$bankTiyin',
      'goldTiyin': '$goldTiyin',
      'silverTiyin': '$silverTiyin',
      'tradeGoodsTiyin': '$tradeGoodsTiyin',
      'receivablesTiyin': '$receivablesTiyin',
      'debtsDueTiyin': '$debtsDueTiyin',
      'goldNisabTiyin': '$goldNisab',
      'silverNisabTiyin': '$silverNisab',
    },
  };
}
