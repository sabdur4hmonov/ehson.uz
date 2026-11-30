import 'dart:convert';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';

import '../../core/api.dart';
import '../../core/location.dart';
import '../settings/settings_page.dart';

const bloodGroups = {
  'O_POS': 'O+',
  'O_NEG': 'O−',
  'A_POS': 'A+',
  'A_NEG': 'A−',
  'B_POS': 'B+',
  'B_NEG': 'B−',
  'AB_POS': 'AB+',
  'AB_NEG': 'AB−',
};

const secureBloodCard = FlutterSecureStorage(
  iOptions: IOSOptions(
    accessibility: KeychainAccessibility.unlocked_this_device,
  ),
);
String bloodCardKey(String actorId) => 'ehson.donor-card.$actorId';

typedef DonorCard = ({String group, String? lastDonatedOn});

final bloodWorkspace = FutureProvider.autoDispose((ref) async {
  final api = ref.watch(apiProvider);
  final actor = await api.privateGet<Json>('/auth/me');
  final actorId = actor['id'] as String;
  final value = await secureBloodCard.read(key: bloodCardKey(actorId));
  final saved = value == null ? null : jsonDecode(value) as Json;
  final group = saved?['bloodGroup'] as String?;
  final DonorCard? card = group != null && bloodGroups.containsKey(group)
      ? (group: group, lastDonatedOn: saved?['lastDonatedOn'] as String?)
      : null;
  final activity = await api.privateGet<List<dynamic>>('/blood/activity');
  return (actorId: actorId, card: card, activity: activity.cast<Json>());
});

final bloodHospitals = FutureProvider.autoDispose<List<Json>>((ref) async {
  if (!ref.watch(signedIn)) return [];
  final data = await ref.watch(apiProvider).privateGet<Json>('/blood/operator');
  return (data['hospitals'] as List).cast<Json>();
});

final bloodRequests = FutureProvider.autoDispose<List<Json>>((ref) async {
  if ((await ref.watch(bloodHospitals.future)).isEmpty) return [];
  final data = await ref
      .watch(apiProvider)
      .privateGet<List<dynamic>>('/blood/requests');
  return data.cast<Json>();
});

Future<Json> bloodMatchBody(DonorCard card) async {
  try {
    final position = await readPreciseLocation();
    if (position.isMocked || position.accuracy > 1000) {
      throw const BloodLocationError();
    }
    return {
      'bloodGroup': card.group,
      if (card.lastDonatedOn != null) 'lastDonatedOn': card.lastDonatedOn,
      'lat': position.latitude,
      'lng': position.longitude,
    };
  } catch (_) {
    throw const BloodLocationError();
  }
}

class BloodLocationError implements Exception {
  const BloodLocationError();
}
