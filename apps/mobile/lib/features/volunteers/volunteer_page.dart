import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../core/api.dart';
import '../../core/i18n.dart';
import '../../core/location.dart';
import '../settings/settings_page.dart';

const _skills = ['FIELD_VISIT', 'FIRST_AID', 'LOGISTICS', 'EVENT_SUPPORT'];
const _regions = [
  'KARAKALPAKSTAN',
  'ANDIJON',
  'BUXORO',
  'FARGONA',
  'JIZZAX',
  'NAMANGAN',
  'NAVOIY',
  'QASHQADARYO',
  'SAMARQAND',
  'SIRDARYO',
  'SURXONDARYO',
  'TOSHKENT',
  'TOSHKENT_SHAHRI',
  'XORAZM',
];

final volunteerWorkspace = FutureProvider.autoDispose((ref) async {
  final api = ref.watch(apiProvider);
  final account = await api.privateGet<Json>('/volunteers/me');
  final visits = await api.privateGet<List<dynamic>>('/volunteers/visits');
  return (profile: account['profile'] as Json?, visits: visits.cast<Json>());
});

class VolunteerPage extends ConsumerWidget {
  const VolunteerPage({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final copy = Copy.of(context);
    return Scaffold(
      appBar: AppBar(title: Text(copy['volunteers'])),
      body: ref.watch(signedIn)
          ? ref
                .watch(volunteerWorkspace)
                .when(
                  loading: () =>
                      const Center(child: CircularProgressIndicator()),
                  error: (_, _) => Center(child: Text(copy['error'])),
                  data: (workspace) {
                    final profile = workspace.profile;
                    final count = profile?['ratingCount'] as int? ?? 0;
                    final rating = count == 0
                        ? null
                        : (profile!['ratingTotal'] as int) / count;
                    return ListView(
                      padding: const EdgeInsets.all(16),
                      children: [
                        if (profile != null) ...[
                          Text(copy['volunteer_${profile['status']}']),
                          Text(
                            '${copy['volunteerMinutes']} · ${profile['serviceMinutes']}',
                          ),
                          if (rating != null)
                            Text(
                              '${copy['volunteerRating']} · ${rating.toStringAsFixed(1)} / 5',
                            ),
                        ],
                        OutlinedButton(
                          onPressed: () => showDialog<void>(
                            context: context,
                            builder: (_) => _VolunteerForm(profile: profile),
                          ),
                          child: Text(copy['volunteerProfile']),
                        ),
                        for (final visit in workspace.visits)
                          ListTile(
                            title: Text(
                              (visit['campaign'] as Json)['region'] as String,
                            ),
                            subtitle: Text(
                              copy['volunteer_${visit['status']}'],
                            ),
                            enabled:
                                profile?['status'] == 'ACTIVE' &&
                                visit['status'] == 'ASSIGNED',
                            onTap: () => showDialog<void>(
                              context: context,
                              builder: (_) => _VolunteerForm(
                                visitId: visit['id'] as String,
                              ),
                            ),
                          ),
                      ],
                    );
                  },
                )
          : Center(
              child: FilledButton(
                onPressed: () => context.push('/login'),
                child: Text(copy['signIn']),
              ),
            ),
    );
  }
}

class _VolunteerForm extends ConsumerStatefulWidget {
  const _VolunteerForm({this.profile, this.visitId});
  final Json? profile;
  final String? visitId;

  @override
  ConsumerState<_VolunteerForm> createState() => _VolunteerFormState();
}

class _VolunteerFormState extends ConsumerState<_VolunteerForm> {
  final note = TextEditingController();
  final minutes = TextEditingController();
  late String? region = widget.profile?['region'] as String?;
  late final skills = <String>{
    ...?(widget.profile?['skills'] as List<dynamic>?)?.cast<String>(),
  };
  bool busy = false;
  String? feedback;

  @override
  void dispose() {
    note.dispose();
    minutes.dispose();
    super.dispose();
  }

  Future<void> save() async {
    final visitId = widget.visitId;
    final duration = int.tryParse(minutes.text);
    if (visitId == null
        ? region == null || skills.isEmpty
        : duration == null ||
              duration < 1 ||
              duration > 480 ||
              note.text.trim().length < 3) {
      setState(() => feedback = 'applicationRequired');
      return;
    }
    final api = ref.read(apiProvider);
    setState(() {
      busy = true;
      feedback = null;
    });
    try {
      if (visitId == null) {
        await api.post('/volunteers/me', {
          'region': region,
          'skills': skills.toList(),
        }, withSession: true);
      } else {
        final position = await readPreciseLocation();
        if (position.isMocked) throw StateError('Mock position');
        await api.post('/volunteers/visits/$visitId/report', {
          'lat': position.latitude,
          'lng': position.longitude,
          'note': note.text.trim(),
          'serviceMinutes': duration,
        }, withSession: true);
      }
      if (!mounted) return;
      ref.invalidate(volunteerWorkspace);
      Navigator.pop(context);
    } on DioException catch (error) {
      if (mounted) {
        setState(
          () => feedback = error.response?.statusCode == 403 && visitId == null
              ? 'volunteerMyId'
              : 'error',
        );
      }
    } catch (_) {
      if (mounted) setState(() => feedback = 'locationUnavailable');
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final copy = Copy.of(context);
    final report = widget.visitId != null;
    return AlertDialog(
      title: Text(copy[report ? 'volunteerReport' : 'volunteerProfile']),
      content: SingleChildScrollView(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            if (report) ...[
              Text(copy['volunteerLocation']),
              TextField(
                controller: note,
                maxLength: 500,
                minLines: 2,
                maxLines: 4,
                decoration: InputDecoration(labelText: copy['volunteerReport']),
              ),
              TextField(
                controller: minutes,
                keyboardType: TextInputType.number,
                decoration: InputDecoration(
                  labelText: copy['volunteerMinutes'],
                ),
              ),
            ] else ...[
              DropdownButtonFormField<String>(
                initialValue: region,
                isExpanded: true,
                decoration: InputDecoration(labelText: copy['region']),
                items: [
                  for (final value in _regions)
                    DropdownMenuItem(
                      value: value,
                      child: Text(copy['sponsorRegion_$value']),
                    ),
                ],
                onChanged: busy
                    ? null
                    : (value) => setState(() => region = value),
              ),
              for (final skill in _skills)
                CheckboxListTile(
                  title: Text(copy['volunteer_$skill']),
                  value: skills.contains(skill),
                  onChanged: busy
                      ? null
                      : (selected) => setState(() {
                          if (selected == true) {
                            skills.add(skill);
                          } else {
                            skills.remove(skill);
                          }
                        }),
                ),
            ],
            if (feedback case final message?) Text(copy[message]),
          ],
        ),
      ),
      actions: [
        FilledButton(onPressed: busy ? null : save, child: Text(copy['volunteerSave'])),
      ],
    );
  }
}
