import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'package:dio/dio.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/api.dart';
import '../../core/location.dart';

const sosPilotBuild = bool.fromEnvironment('SOS_PILOT');

final sosPilot = FutureProvider.autoDispose<bool>((ref) async {
  if (!sosPilotBuild) return false;
  final data = await ref
      .watch(apiProvider)
      .get<Json>('/sos/config', cacheable: false);
  return data['enabled'] == true;
});

typedef SosWorkspace = ({
  Json? active,
  List<Json> inbox,
  List<Json> contacts,
  List<Json> trustedBy,
  bool canVolunteer,
  DateTime? availableUntil,
});

final sosWorkspace = FutureProvider.autoDispose<SosWorkspace>((ref) async {
  final api = ref.watch(apiProvider);
  // The first request can refresh the session before the parallel reads.
  final mine = await api.privateGet<Json>('/sos/mine');
  final responses = await Future.wait([
    api.privateGet<List<dynamic>>('/sos/inbox'),
    api.privateGet<Json>('/sos/contacts'),
    api.privateGet<Json>('/sos/availability'),
  ]);
  final people = responses[1] as Json;
  final availability = responses[2] as Json;
  final expires = (availability['availability'] as Json?)?['availableUntil'];
  return (
    active: mine['alert'] as Json?,
    inbox: (responses[0] as List).cast<Json>(),
    contacts: (people['contacts'] as List).cast<Json>(),
    trustedBy: (people['trustedBy'] as List).cast<Json>(),
    canVolunteer: availability['canVolunteer'] == true,
    availableUntil: expires is String ? DateTime.tryParse(expires) : null,
  );
});

final sosAlert = FutureProvider.autoDispose.family<Json, String>(
  (ref, id) => ref.watch(apiProvider).privateGet<Json>('/sos/alerts/$id'),
);

typedef SosUpdate = ({String id, bool incoming});

final sosUpdates = StreamProvider.autoDispose<SosUpdate?>((ref) {
  final api = ref.watch(apiProvider);
  final events = StreamController<SosUpdate?>();
  WebSocket? socket;
  var connecting = false;

  Future<void> connect() async {
    if (events.isClosed || connecting || socket != null) return;
    connecting = true;
    try {
      final data = await api.post(
        '/sos/realtime-ticket',
        {},
        withSession: true,
      );
      final base = Uri.parse(api.dio.options.baseUrl);
      final uri = base.replace(
        scheme: base.scheme == 'https' ? 'wss' : 'ws',
        path: '${base.path.replaceFirst(RegExp(r'/$'), '')}/sos/live',
      );
      final client = await WebSocket.connect(
        uri.toString(),
        protocols: ['ehson-sos-v1', data['ticket'] as String],
      );
      if (events.isClosed) {
        await client.close();
        return;
      }
      socket = client;
      client.pingInterval = const Duration(seconds: 25);
      client.listen(
        (message) {
          if (message is! String || events.isClosed) return;
          final event = jsonDecode(message);
          if (event is Map &&
              event['type'] == 'sos-update' &&
              event['alertId'] is String) {
            events.add((
              id: event['alertId'] as String,
              incoming: event['incoming'] == true,
            ));
          }
        },
        onDone: () => socket = null,
        onError: (Object _) => socket = null,
        cancelOnError: true,
      );
    } catch (_) {
      // Private REST reads remain available if the socket cannot connect.
    } finally {
      connecting = false;
    }
  }

  final polling = Timer.periodic(const Duration(seconds: 20), (_) {
    if (socket == null) unawaited(connect());
    events.add(null);
  });
  ref.onDispose(() {
    polling.cancel();
    unawaited(socket?.close());
    unawaited(events.close());
  });
  unawaited(connect());
  return events.stream;
});

Future<Json> sosPoint() async {
  try {
    final point = await readPreciseLocation();
    if (point.isMocked || point.accuracy > 100) {
      throw const SosInputError('sosLocationRequired');
    }
    return {'lat': point.latitude, 'lng': point.longitude};
  } catch (_) {
    throw const SosInputError('sosLocationRequired');
  }
}

class SosInputError implements Exception {
  const SosInputError(this.label);
  final String label;
}

String sosErrorLabel(Object error) {
  if (error is SosInputError) return error.label;
  final data = error is DioException ? error.response?.data : null;
  final message = data is Map ? data['code'] : null;
  return switch (message) {
    'IDENTITY_UNVERIFIED' => 'sosMyId',
    'SOS_BANNED' => 'sosBanned',
    'SOS_OUTSIDE_PILOT' => 'sosOutsidePilot',
    'SOS_CONTACT_LIMIT' => 'sosContactLimit',
    'SOS_TRUSTED_CONTACTS_REQUIRED' => 'sosContactRequirement',
    'SOS_CALL_103_FIRST' => 'sosMedicalFirst',
    'SOS_UNAVAILABLE' => 'sosUnavailable',
    _ => 'error',
  };
}
