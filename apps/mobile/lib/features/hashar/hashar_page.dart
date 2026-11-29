import 'dart:typed_data';

import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:share_plus/share_plus.dart';
import 'package:timezone/timezone.dart' as tz;

import '../../core/api.dart';
import '../../core/i18n.dart';
import '../../core/location.dart';
import '../mosques/mosques.dart';
import '../prayer/prayer_config.dart';
import '../settings/settings_page.dart';

final hasharEvents = FutureProvider.autoDispose<List<Json>>((ref) async {
  final list = await ref.watch(apiProvider).get<List<dynamic>>('/hashar');
  return list.cast<Json>();
});

final hasharAttendance = FutureProvider.autoDispose<List<Json>>((ref) async {
  if (!ref.watch(signedIn)) return [];
  final list = await ref
      .watch(apiProvider)
      .privateGet<List<dynamic>>('/hashar/participation');
  return list.cast<Json>();
});

class HasharPage extends ConsumerStatefulWidget {
  const HasharPage({super.key});

  @override
  ConsumerState<HasharPage> createState() => _HasharPageState();
}

class _HasharPageState extends ConsumerState<HasharPage> {
  bool showMap = false;
  bool busy = false;

  Future<void> act(String id, String action, {BuildContext? anchor}) async {
    final copy = Copy.of(context);
    final api = ref.read(apiProvider);
    setState(() => busy = true);
    var error = 'error';
    try {
      final path = '/hashar/$id/$action';
      if (action == 'certificate') {
        final data = await api.privateDownload(
          path,
          query: {'locale': copy.tag},
        );
        if (!mounted || anchor?.mounted != true) return;
        final box = anchor!.findRenderObject() as RenderBox;
        await SharePlus.instance.share(
          ShareParams(
            files: [
              XFile.fromData(
                Uint8List.fromList(data),
                mimeType: 'application/pdf',
              ),
            ],
            fileNameOverrides: ['hashar-$id.pdf'],
            sharePositionOrigin: box.localToGlobal(Offset.zero) & box.size,
          ),
        );
        return;
      }

      final body = <String, dynamic>{};
      if (action == 'check-in' || action == 'check-out') {
        error = 'locationUnavailable';
        final position = await readPreciseLocation();
        if (position.isMocked || position.accuracy > 100) {
          throw StateError('Precise location is unavailable');
        }
        body.addAll({
          'lat': position.latitude,
          'lng': position.longitude,
          'accuracy': position.accuracy,
        });
        error = 'error';
      }
      await api.post(path, body, withSession: true);
      if (!mounted) return;
      ref.invalidate(hasharAttendance);
      ref.invalidate(hasharEvents);
    } on DioException catch (request) {
      final data = request.response?.data;
      final code = data is Map ? data['code'] : null;
      _feedback(
        copy[switch (code) {
          'HASHAR_OUTSIDE_LOCATION' => 'hasharOutside',
          'HASHAR_FULL' => 'hasharFull',
          'ACTIVE_VOLUNTEER_REQUIRED' => 'hasharVolunteerRequired',
          'HASHAR_SKILLS_REQUIRED' => 'hasharSkillRequired',
          _ => error,
        }],
      );
    } catch (_) {
      _feedback(copy[error]);
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  void _feedback(String message) {
    if (mounted) {
      ScaffoldMessenger.of(
        context,
      ).showSnackBar(SnackBar(content: Text(message)));
    }
  }

  Widget _event(Json event, Json? attendance, bool signed, Copy copy) {
    final id = event['id'] as String;
    final now = DateTime.now();
    final starts = DateTime.parse(event['startsAt'] as String);
    final ends = DateTime.parse(event['endsAt'] as String);
    final started = !now.isBefore(starts);
    final ended = !now.isBefore(ends);
    final cancelled = event['status'] == 'CANCELLED';
    final local = tz.TZDateTime.from(starts, uzbekistan);
    final material = MaterialLocalizations.of(context);
    final date = '${material.formatCompactDate(local)} ${timeLabel(local)}';
    final count = (event['_count'] as Json)['attendance'] as int;
    final available = (event['slots'] as int) - count;
    final skills = (event['requiredSkills'] as List<dynamic>)
        .map((skill) => copy['volunteer_$skill'])
        .join(', ');
    final status = attendance?['status'];
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              event['title'] as String,
              style: Theme.of(context).textTheme.titleMedium,
            ),
            Text('${event['locationName']} · $date'),
            Text('${copy['hasharOrganizer']} · ${event['organizerName']}'),
            Text(event['description'] as String),
            if (skills.isNotEmpty) Text(skills),
            if (cancelled) Text(copy['hasharCancelled']),
            if (!cancelled && !started)
              Text('${copy['hasharAvailable']} · $available'),
            if (status == 'COMPLETED') ...[
              Text(
                '${copy['volunteerMinutes']} · ${attendance?['serviceMinutes']}',
              ),
              Builder(
                builder: (anchor) => OutlinedButton.icon(
                  onPressed: busy
                      ? null
                      : () => act(id, 'certificate', anchor: anchor),
                  icon: const Icon(Icons.picture_as_pdf_outlined),
                  label: Text(copy['hasharCertificate']),
                ),
              ),
            ] else if (!cancelled) ...[
              if (status == 'CHECKED_IN' &&
                  now.isBefore(ends.add(const Duration(minutes: 30))))
                FilledButton(
                  onPressed: busy ? null : () => act(id, 'check-out'),
                  child: Text(copy['hasharCheckOut']),
                ),
              if (status == 'RSVP') ...[
                if (!ended &&
                    !now.isBefore(starts.subtract(const Duration(minutes: 30))))
                  FilledButton(
                    onPressed: busy ? null : () => act(id, 'check-in'),
                    child: Text(copy['hasharCheckIn']),
                  ),
                if (!started)
                  OutlinedButton(
                    onPressed: busy ? null : () => act(id, 'withdraw'),
                    child: Text(copy['hasharWithdraw']),
                  ),
              ],
              if (status == null && !started && available > 0)
                FilledButton(
                  onPressed: busy
                      ? null
                      : signed
                      ? () => act(id, 'rsvp')
                      : () => context.push('/login'),
                  child: Text(copy[signed ? 'hasharJoin' : 'signIn']),
                ),
            ],
          ],
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final copy = Copy.of(context);
    final signed = ref.watch(signedIn);
    final participation = ref.watch(hasharAttendance);
    final bookings = {
      for (final booking in participation.valueOrNull ?? <Json>[])
        (booking['event'] as Json)['id'] as String: booking,
    };
    return Scaffold(
      appBar: AppBar(title: Text(copy['hashar'])),
      body: ref
          .watch(hasharEvents)
          .when(
            loading: () => const Center(child: CircularProgressIndicator()),
            error: (_, _) => Center(child: Text(copy['error'])),
            data: (events) {
              final combined = {
                for (final item in events) item['id'] as String: item,
                for (final booking in bookings.values)
                  (booking['event'] as Json)['id'] as String:
                      booking['event'] as Json,
              };
              final markers = [
                for (final event in events)
                  {
                    'lat': event['latitude'],
                    'lng': event['longitude'],
                    'name': event['title'],
                  },
              ];
              return RefreshIndicator(
                onRefresh: () {
                  ref.invalidate(hasharAttendance);
                  return ref.refresh(hasharEvents.future);
                },
                child: ListView(
                  physics: const AlwaysScrollableScrollPhysics(),
                  padding: const EdgeInsets.all(16),
                  children: [
                    if (signed && participation.hasError) Text(copy['error']),
                    if (combined.isEmpty) Text(copy['hasharEmpty']),
                    if (markers.isNotEmpty) ...[
                      Align(
                        alignment: Alignment.centerLeft,
                        child: OutlinedButton.icon(
                          onPressed: () => setState(() => showMap = !showMap),
                          icon: Icon(
                            showMap ? Icons.list_alt : Icons.map_outlined,
                          ),
                          label: Text(
                            copy[showMap ? 'hasharList' : 'hasharMap'],
                          ),
                        ),
                      ),
                      if (showMap)
                        SizedBox(
                          height: 280,
                          child: OpenStreetMapView((
                            lat: (markers.first['lat'] as num).toDouble(),
                            lng: (markers.first['lng'] as num).toDouble(),
                          ), markers),
                        ),
                    ],
                    for (final entry in combined.entries)
                      _event(entry.value, bookings[entry.key], signed, copy),
                  ],
                ),
              );
            },
          ),
    );
  }
}
