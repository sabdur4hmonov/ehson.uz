import 'dart:async';
import 'dart:typed_data';

import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:record/record.dart';

import '../../core/api.dart';
import '../../core/i18n.dart';

final voiceApplicationEnabled = FutureProvider.autoDispose<bool>((ref) async {
  final config = await ref
      .watch(apiProvider)
      .privateGet<Json>('/voice-applications/config');
  return config['enabled'] == true;
});

class VoiceApplicationDialog extends ConsumerStatefulWidget {
  const VoiceApplicationDialog({super.key});

  @override
  ConsumerState<VoiceApplicationDialog> createState() =>
      _VoiceApplicationDialogState();
}

class _VoiceApplicationDialogState extends ConsumerState<VoiceApplicationDialog>
    with WidgetsBindingObserver {
  static const captureLimit = Duration(minutes: 1);
  static const sampleRate = 16000;
  static const maxBytes = sampleRate * 2 * 60;
  final recorder = AudioRecorder();
  final cancelUpload = CancelToken();
  final captured = BytesBuilder();
  final draft = TextEditingController();
  StreamSubscription<Uint8List>? subscription;
  Timer? timer;
  Uint8List? audio;
  String? mockText;
  String? failure;
  bool recording = false;
  bool busy = false;
  bool editing = false;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    timer?.cancel();
    cancelUpload.cancel();
    unawaited(subscription?.cancel());
    unawaited(recorder.dispose());
    clearAudio();
    draft.dispose();
    super.dispose();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (recording &&
        (state == AppLifecycleState.paused ||
            state == AppLifecycleState.hidden)) {
      unawaited(stop(discard: true));
    }
  }

  void clearAudio() {
    final previous = audio;
    previous?.fillRange(0, previous.length, 0);
    audio = null;
    captured.clear();
  }

  Future<void> start() async {
    if (busy) return;
    setState(() {
      busy = true;
      failure = null;
    });
    try {
      final permitted = await recorder.hasPermission();
      if (!mounted) return;
      if (!permitted) {
        setState(() => failure = 'voicePermission');
        return;
      }
      clearAudio();
      final stream = await recorder.startStream(
        const RecordConfig(
          encoder: AudioEncoder.pcm16bits,
          sampleRate: sampleRate,
          numChannels: 1,
        ),
      );
      if (!mounted) return;
      setState(() => recording = true);
      timer = Timer(captureLimit, () => unawaited(stop()));
      subscription = stream.listen((chunk) {
        final room = maxBytes - captured.length;
        if (room <= 0) return;
        captured.add(
          chunk.length <= room ? chunk : Uint8List.sublistView(chunk, 0, room),
        );
        if (captured.length == maxBytes) unawaited(stop());
      }, onError: (Object _) => unawaited(stop(discard: true)));
    } catch (_) {
      if (mounted) setState(() => failure = 'voiceRecordingError');
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  Future<void> stop({bool discard = false}) async {
    if (!recording || busy) return;
    setState(() {
      busy = true;
      recording = false;
    });
    timer?.cancel();
    try {
      await recorder.stop();
      await subscription?.cancel();
      subscription = null;
      if (!mounted) return;
      final bytes = captured.takeBytes();
      if (discard || bytes.isEmpty) {
        bytes.fillRange(0, bytes.length, 0);
        setState(() => failure = 'voiceRecordingError');
      } else {
        setState(() => audio = bytes);
      }
    } catch (_) {
      if (mounted) {
        clearAudio();
        setState(() => failure = 'voiceRecordingError');
      }
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  Future<void> transcribe() async {
    final bytes = audio;
    if (busy || bytes == null) return;
    setState(() {
      busy = true;
      failure = null;
    });
    try {
      final result = await ref
          .read(apiProvider)
          .privateMultipart(
            '/voice-applications/transcriptions',
            () => FormData.fromMap({
              'audio': MultipartFile.fromBytes(
                bytes,
                filename: 'voice.pcm',
                contentType: DioMediaType('audio', 'pcm'),
              ),
            }),
            cancelToken: cancelUpload,
          );
      if (!mounted) return;
      final text = result['text'] as String;
      clearAudio();
      draft.text = text;
      setState(() {
        editing = true;
        mockText = result['source'] == 'MOCK' ? text : null;
      });
    } catch (_) {
      if (mounted) setState(() => failure = 'error');
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final copy = Copy.of(context);
    final issue = failure;
    final accepted =
        draft.text.trim().length >= 5 && draft.text.trim() != mockText;
    return AlertDialog(
      title: Text(copy['voiceApplication']),
      content: SingleChildScrollView(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            if (editing) ...[
              if (mockText != null) Text(copy['voiceMock']),
              const SizedBox(height: 12),
              TextField(
                controller: draft,
                onChanged: (_) => setState(() {}),
                maxLines: 5,
                maxLength: 4000,
                decoration: InputDecoration(
                  labelText: copy['applicationPurpose'],
                ),
              ),
            ] else ...[
              Text(copy['voiceRecordingNotice']),
              if (recording) Text(copy['voiceRecording']),
              if (audio != null) Text(copy['voiceRecordingReady']),
            ],
            if (busy) const LinearProgressIndicator(),
            if (issue != null) Text(copy[issue]),
          ],
        ),
      ),
      actions: [
        TextButton(
          onPressed: () => Navigator.pop(context),
          child: Text(MaterialLocalizations.of(context).cancelButtonLabel),
        ),
        if (editing)
          FilledButton(
            onPressed: accepted
                ? () => Navigator.pop(context, draft.text.trim())
                : null,
            child: Text(copy['voiceConfirm']),
          )
        else if (recording)
          FilledButton(
            onPressed: busy ? null : stop,
            child: Text(copy['voiceStop']),
          )
        else ...[
          OutlinedButton(
            onPressed: busy ? null : start,
            child: Text(
              copy[audio == null ? 'voiceStart' : 'voiceRecordAgain'],
            ),
          ),
          if (audio != null)
            FilledButton(
              onPressed: busy ? null : transcribe,
              child: Text(copy['voiceTranscribe']),
            ),
        ],
      ],
    );
  }
}
