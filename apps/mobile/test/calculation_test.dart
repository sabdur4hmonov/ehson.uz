import 'package:flutter_test/flutter_test.dart';
import 'package:mobile/features/zakat/calculation.dart';

void main() {
  test('mirrors the shared Hanafi calculations using exact tiyin', () {
    Map<String, Object> calculate(Nisab mode) => calculateZakat(
      cashTiyin: BigInt.from(590000),
      bankTiyin: BigInt.from(10000),
      goldGrams: '1.0',
      silverGrams: '0,500',
      tradeGoodsTiyin: BigInt.from(10000),
      receivablesTiyin: BigInt.from(5000),
      debtsDueTiyin: BigInt.from(15500),
      goldPriceTiyinPerGram: BigInt.from(40000),
      silverPriceTiyinPerGram: BigInt.from(1000),
      mode: mode,
    );
    final result = calculate(Nisab.lower);
    expect(result['nisabTiyin'], '595000');
    expect(result['zakatableWealthTiyin'], '640000');
    expect(result['zakatDueTiyin'], '16000');
    expect(calculate(Nisab.gold)['isObligatory'], isFalse);
    expect(somToTiyin('10,05'), BigInt.from(1005));
    expect(() => somToTiyin('0.105'), throwsFormatException);
  });
}
