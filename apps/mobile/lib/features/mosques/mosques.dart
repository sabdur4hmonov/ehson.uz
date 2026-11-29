import 'package:flutter/material.dart';
import 'package:flutter_map/flutter_map.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:geolocator/geolocator.dart';
import 'package:latlong2/latlong.dart';

import '../../core/api.dart';
import '../../core/i18n.dart';
import '../prayer/prayer_page.dart';

typedef CenterPoint = ({double lat, double lng});
final mosqueResults = FutureProvider.autoDispose
    .family<List<Json>, CenterPoint>((ref, point) async {
      final data = await ref
          .watch(apiProvider)
          .get<List<dynamic>>(
            '/mosques/nearby',
            query: {
              'lat': point.lat.toStringAsFixed(3),
              'lng': point.lng.toStringAsFixed(3),
              'radiusKm': 8,
            },
          );
      return data
          .map((item) => Map<String, dynamic>.from(item as Map))
          .toList();
    });

abstract class MapView extends StatelessWidget {
  const MapView({super.key});
}

class OpenStreetMapView extends MapView {
  const OpenStreetMapView(this.point, this.mosques, {super.key});
  final CenterPoint point;
  final List<Json> mosques;

  @override
  Widget build(BuildContext context) {
    return FlutterMap(
      options: MapOptions(
        initialCenter: LatLng(point.lat, point.lng),
        initialZoom: 12,
      ),
      children: [
        TileLayer(
          urlTemplate: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
          userAgentPackageName: 'uz.ehson.mobile',
        ),
        MarkerLayer(
          markers: [
            for (final mosque in mosques)
              Marker(
                point: LatLng(
                  (mosque['lat'] as num).toDouble(),
                  (mosque['lng'] as num).toDouble(),
                ),
                child: Tooltip(
                  message: mosque['name'] as String,
                  child: const Icon(
                    Icons.place,
                    color: Color(0xff14583c),
                    size: 30,
                  ),
                ),
              ),
          ],
        ),
        const Align(
          alignment: Alignment.bottomRight,
          child: ColoredBox(
            color: Colors.white,
            child: Text(
              '© OpenStreetMap contributors',
              style: TextStyle(fontSize: 11),
            ),
          ),
        ),
      ],
    );
  }
}

// TODO: Add a Yandex MapKit implementation after onboarding.
class MosquesPage extends ConsumerStatefulWidget {
  const MosquesPage({super.key});

  @override
  ConsumerState<MosquesPage> createState() => _MosquesPageState();
}

class _MosquesPageState extends ConsumerState<MosquesPage> {
  CenterPoint? position;
  bool showMap = false;

  @override
  Widget build(BuildContext context) {
    final copy = Copy.of(context);
    final city = ref.watch(currentCity);
    final point = position ?? (lat: city.lat, lng: city.lng);
    final results = ref.watch(mosqueResults(point));
    return Scaffold(
      appBar: AppBar(title: Text(copy['mosques'])),
      body: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          OutlinedButton.icon(
            icon: const Icon(Icons.my_location),
            label: Text(copy['detect']),
            onPressed: () async {
              try {
                var permission = await Geolocator.checkPermission();
                if (permission == LocationPermission.denied) {
                  permission = await Geolocator.requestPermission();
                }
                if (permission == LocationPermission.denied ||
                    permission == LocationPermission.deniedForever) {
                  throw StateError('location');
                }
                final location = await Geolocator.getCurrentPosition(
                  locationSettings: const LocationSettings(
                    timeLimit: Duration(seconds: 12),
                  ),
                );
                if (mounted) {
                  setState(
                    () => position = (
                      lat: location.latitude,
                      lng: location.longitude,
                    ),
                  );
                }
              } catch (_) {
                if (context.mounted) {
                  ScaffoldMessenger.of(context).showSnackBar(
                    SnackBar(content: Text(copy['locationUnavailable'])),
                  );
                }
              }
            },
          ),
          if (!showMap)
            IconButton(
              tooltip: copy['mosques'],
              icon: const Icon(Icons.map_outlined),
              onPressed: () => setState(() => showMap = true),
            ),
          if (showMap)
            SizedBox(
              height: 290,
              child: OpenStreetMapView(
                point,
                results.valueOrNull ?? [],
                key: ValueKey(point),
              ),
            ),
          ...results.when(
            loading: () => [const LinearProgressIndicator()],
            error: (_, _) => [
              TextButton(
                onPressed: () => ref.invalidate(mosqueResults(point)),
                child: Text(copy['retry']),
              ),
            ],
            data: (items) => items.isEmpty
                ? [Text(copy['empty'])]
                : [
                    for (final mosque in items)
                      ExpansionTile(
                        leading: const Icon(Icons.mosque_outlined),
                        title: Text(mosque['name'] as String),
                        subtitle: Text(
                          [
                            if (mosque['source'] == 'SAMPLE') copy['sample'],
                            mosque['address'] as String,
                            if (mosque['jumaTime'] != null)
                              '${copy['juma']} ${mosque['jumaTime']}',
                          ].join(' · '),
                        ),
                        children: [
                          if (mosque['imam'] case final String name)
                            ListTile(
                              title: Text(copy['imam']),
                              subtitle: Text(name),
                            ),
                          Padding(
                            padding: const EdgeInsets.symmetric(horizontal: 12),
                            child: Wrap(
                              spacing: 6,
                              children: [
                                for (final key in [
                                  'womenSection',
                                  'wudu',
                                  'parking',
                                  'accessible',
                                ])
                                  if (mosque[key] == true)
                                    Chip(label: Text(copy[key])),
                              ],
                            ),
                          ),
                        ],
                      ),
                  ],
          ),
        ],
      ),
    );
  }
}
