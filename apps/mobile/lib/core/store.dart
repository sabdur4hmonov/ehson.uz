import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:hive_flutter/hive_flutter.dart';

final settings = Provider<Box<dynamic>>((ref) => Hive.box<dynamic>('settings'));
final cache = Provider<Box<dynamic>>(
  (ref) => Hive.box<dynamic>('public-cache'),
);

final language = StateNotifierProvider<Setting<String>, String>(
  (ref) => Setting(ref.watch(settings), 'locale', 'uz-Latn'),
);
final fontSize = StateNotifierProvider<Setting<int>, int>(
  (ref) => Setting(ref.watch(settings), 'fontSize', 0),
);
final selectedCity = StateNotifierProvider<Setting<String>, String>(
  (ref) => Setting(ref.watch(settings), 'city', 'Tashkent'),
);
final tasbihCount = StateNotifierProvider<Setting<int>, int>(
  (ref) => Setting(ref.watch(settings), 'tasbih', 0),
);
final tasbihTarget = StateNotifierProvider<Setting<int>, int>(
  (ref) => Setting(ref.watch(settings), 'tasbihTarget', 33),
);
final haptics = StateNotifierProvider<Setting<bool>, bool>(
  (ref) => Setting(ref.watch(settings), 'haptics', true),
);

class Setting<T> extends StateNotifier<T> {
  Setting(this.box, this.key, T initial, {T Function(Object?)? decode})
    : super(
        decode == null
            ? box.get(key, defaultValue: initial) as T
            : decode(box.get(key)),
      );
  final Box<dynamic> box;
  final String key;

  Future<void> set(T value) async {
    state = value;
    await box.put(key, value);
  }
}
