import 'package:dio/dio.dart';
import 'package:file_selector/file_selector.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:timezone/timezone.dart' as tz;

import '../../core/api.dart';
import '../../core/i18n.dart';
import '../prayer/prayer_config.dart';
import '../settings/settings_page.dart';
import 'charity.dart';
import 'voice_application.dart';

final applicationIdentity = FutureProvider.autoDispose<bool>((ref) async {
  if (!ref.watch(signedIn)) return false;
  final actor = await ref.watch(apiProvider).privateGet<Json>('/auth/me');
  return actor['myidVerified'] == true &&
      (actor['roles'] as List).contains('BENEFICIARY');
});

final funds = FutureProvider.autoDispose<List<Json>>((ref) async {
  final data = await ref
      .watch(apiProvider)
      .privateGet<List<dynamic>>('/funds/options');
  return data.cast<Json>();
});

const contentTypes = {
  'pdf': 'application/pdf',
  'jpg': 'image/jpeg',
  'jpeg': 'image/jpeg',
  'png': 'image/png',
  'heic': 'image/heic',
};
const risks = ['LIFE_THREATENING', 'HEALTH', 'LIVING_CONDITIONS', 'OTHER'];

class ApplicationPage extends ConsumerStatefulWidget {
  const ApplicationPage({super.key});

  @override
  ConsumerState<ApplicationPage> createState() => _ApplicationPageState();
}

class _ApplicationPageState extends ConsumerState<ApplicationPage> {
  final form = GlobalKey<FormState>();
  final title = TextEditingController();
  final purpose = TextEditingController();
  final region = TextEditingController();
  final amount = TextEditingController();
  String category = categories.first;
  String risk = risks.last;
  String? fundId;
  DateTime? deadline;
  String? draftId;
  int uploaded = 0;
  bool busy = false;
  String? feedback;

  @override
  void dispose() {
    title.dispose();
    purpose.dispose();
    region.dispose();
    amount.dispose();
    super.dispose();
  }

  Future<void> perform(Future<void> Function(Api) action) async {
    setState(() {
      busy = true;
      feedback = null;
    });
    try {
      await action(ref.read(apiProvider));
    } catch (_) {
      if (mounted) setState(() => feedback = 'error');
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  Future<void> createDraft() async {
    if (!form.currentState!.validate() || fundId == null || deadline == null) {
      setState(() => feedback = 'applicationRequired');
      return;
    }
    final date = deadline!;
    await perform((api) async {
      final draft = await api.post('/campaigns', {
        'title': title.text.trim(),
        'purpose': purpose.text.trim(),
        'region': region.text.trim(),
        'targetTiyin': (BigInt.parse(amount.text.trim()) * BigInt.from(100))
            .toString(),
        'deadline': tz.TZDateTime(
          uzbekistan,
          date.year,
          date.month,
          date.day,
          23,
          59,
        ).toUtc().toIso8601String(),
        'category': category,
        'riskLevel': risk,
        'fundId': fundId,
      }, withSession: true);
      if (mounted) setState(() => draftId = draft['id'] as String);
    });
  }

  Future<void> addVoiceText() async {
    final text = await showDialog<String>(
      context: context,
      builder: (context) => const VoiceApplicationDialog(),
    );
    if (!mounted || text == null) return;
    final prior = purpose.text.trim();
    final combined = prior.isEmpty ? text : '$prior\n$text';
    if (combined.length > 4000) {
      setState(() => feedback = 'voiceTooLong');
      return;
    }
    purpose.text = combined;
    setState(() => feedback = null);
  }

  Future<void> uploadDocument() => perform((api) async {
    final file = await openFile(
      acceptedTypeGroups: const [
        XTypeGroup(
          extensions: ['pdf', 'jpg', 'jpeg', 'png', 'heic'],
          mimeTypes: [
            'application/pdf',
            'image/jpeg',
            'image/png',
            'image/heic',
          ],
          uniformTypeIdentifiers: [
            'com.adobe.pdf',
            'public.jpeg',
            'public.png',
            'public.heic',
          ],
        ),
      ],
    );
    if (file == null || !mounted) return;
    final length = await file.length();
    final type = contentTypes[file.name.split('.').last.toLowerCase()];
    if (!mounted) return;
    if (type == null || length == 0 || length > 15 * 1024 * 1024) {
      setState(() => feedback = 'applicationFileLimits');
      return;
    }
    final target = await api.post('/campaigns/$draftId/documents', {
      'type': category == 'STUDENT_CONTRACT'
          ? 'UNIVERSITY_CONTRACT'
          : 'SUPPORTING_DOCUMENT',
      'contentType': type,
      'contentLength': length,
    }, withSession: true);
    final uri = Uri.parse(target['url'] as String);
    if (uri.scheme != 'https' && uri.scheme != 'http') {
      throw const FormatException();
    }
    await api.dio.putUri<void>(
      uri,
      data: file.openRead(),
      options: Options(
        followRedirects: false,
        headers: {
          ...Map<String, dynamic>.from(target['headers'] as Map),
          Headers.contentLengthHeader: length,
        },
      ),
    );
    if (mounted) setState(() => uploaded++);
  });

  Widget buildDraft(Copy copy) => ref
      .watch(funds)
      .when(
        loading: () => const CircularProgressIndicator(),
        error: (_, _) => Text(copy['error']),
        data: (options) => Form(
          key: form,
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              if (ref.watch(voiceApplicationEnabled).valueOrNull == true)
                OutlinedButton.icon(
                  onPressed: busy ? null : addVoiceText,
                  icon: const Icon(Icons.mic_none_outlined),
                  label: Text(copy['voiceApplication']),
                ),
              for (final (controller, label, min, max) in [
                (title, 'applicationTitle', 3, 150),
                (purpose, 'applicationPurpose', 5, 4000),
                (region, 'region', 1, 80),
              ])
                TextFormField(
                  controller: controller,
                  maxLength: max,
                  maxLines: identical(controller, purpose) ? 4 : 1,
                  decoration: InputDecoration(labelText: copy[label]),
                  validator: (value) => (value?.trim().length ?? 0) < min
                      ? copy['applicationRequired']
                      : null,
                ),
              TextFormField(
                controller: amount,
                decoration: InputDecoration(labelText: copy['amount']),
                keyboardType: TextInputType.number,
                validator: (value) =>
                    RegExp(r'^[1-9][0-9]{0,13}$').hasMatch(value?.trim() ?? '')
                    ? null
                    : copy['applicationRequired'],
              ),
              DropdownButtonFormField<String>(
                initialValue: category,
                decoration: InputDecoration(labelText: copy['category']),
                items: [
                  for (final value in categories)
                    DropdownMenuItem(value: value, child: Text(copy[value])),
                ],
                onChanged: busy
                    ? null
                    : (value) => category = value ?? category,
              ),
              DropdownButtonFormField<String>(
                initialValue: risk,
                decoration: InputDecoration(labelText: copy['applicationRisk']),
                items: [
                  for (final value in risks)
                    DropdownMenuItem(value: value, child: Text(copy[value])),
                ],
                onChanged: busy ? null : (value) => risk = value ?? risk,
              ),
              DropdownButtonFormField<String>(
                initialValue: fundId,
                isExpanded: true,
                decoration: InputDecoration(labelText: copy['fund']),
                items: [
                  for (final fund in options)
                    DropdownMenuItem(
                      value: fund['id'] as String,
                      child: Text(fund['name'] as String),
                    ),
                ],
                onChanged: busy ? null : (value) => fundId = value,
              ),
              OutlinedButton(
                onPressed: busy
                    ? null
                    : () async {
                        final now = tz.TZDateTime.now(uzbekistan);
                        final first = DateTime(
                          now.year,
                          now.month,
                          now.day + 2,
                        );
                        final picked = await showDatePicker(
                          context: context,
                          initialDate: deadline ?? first,
                          firstDate: first,
                          lastDate: DateTime(now.year + 2, now.month, now.day),
                        );
                        if (mounted && picked != null) {
                          setState(() => deadline = picked);
                        }
                      },
                child: Text(
                  deadline == null
                      ? copy['applicationDeadline']
                      : MaterialLocalizations.of(
                          context,
                        ).formatCompactDate(deadline!),
                ),
              ),
              FilledButton(
                onPressed: busy ? null : createDraft,
                child: Text(copy['applicationDraft']),
              ),
            ],
          ),
        ),
      );

  @override
  Widget build(BuildContext context) {
    final copy = Copy.of(context);
    final signed = ref.watch(signedIn);
    final verified = ref.watch(applicationIdentity);
    return Scaffold(
      appBar: AppBar(title: Text(copy['application'])),
      body: ListView(
        padding: const EdgeInsets.all(20),
        children: [
          if (!signed)
            FilledButton(
              onPressed: () => context.push('/login'),
              child: Text(copy['signIn']),
            )
          else
            verified.when(
              loading: () => const Center(child: CircularProgressIndicator()),
              error: (_, _) => Text(copy['error']),
              data: (verified) {
                if (!verified) {
                  return Column(
                    children: [
                      Text(copy['applicationIdentity']),
                      if (const bool.fromEnvironment('MOCK_MYID'))
                        OutlinedButton(
                          onPressed: busy
                              ? null
                              : () => perform((api) async {
                                  await api.post('/auth/myid', {
                                    'token': 'mock-identity-confirmed',
                                  }, withSession: true);
                                  if (mounted) {
                                    ref.invalidate(applicationIdentity);
                                  }
                                }),
                          child: Text(copy['applicationMockIdentity']),
                        ),
                    ],
                  );
                }
                if (draftId == null) return buildDraft(copy);
                return Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    Text(title.text.trim()),
                    Text(copy['applicationFileLimits']),
                    Text('${copy['applicationUploaded']} · $uploaded'),
                    OutlinedButton(
                      onPressed: busy ? null : uploadDocument,
                      child: Text(
                        copy[category == 'STUDENT_CONTRACT'
                            ? 'applicationUploadContract'
                            : 'applicationUpload'],
                      ),
                    ),
                    FilledButton(
                      onPressed: busy || uploaded == 0
                          ? null
                          : () => perform((api) async {
                              await api.post(
                                '/campaigns/$draftId/submit',
                                {},
                                withSession: true,
                              );
                              if (!context.mounted) return;
                              ScaffoldMessenger.of(context).showSnackBar(
                                SnackBar(
                                  content: Text(copy['applicationSubmitted']),
                                ),
                              );
                              context.pop();
                            }),
                      child: Text(copy['applicationSubmit']),
                    ),
                  ],
                );
              },
            ),
          if (feedback != null) Text(copy[feedback!]),
        ],
      ),
    );
  }
}
