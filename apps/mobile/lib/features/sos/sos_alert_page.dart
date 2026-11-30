import 'package:dio/dio.dart';
import 'package:file_selector/file_selector.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../core/api.dart';
import '../../core/i18n.dart';
import '../settings/settings_page.dart';
import 'sos_data.dart';

class SosAlertPage extends ConsumerStatefulWidget {
  const SosAlertPage(this.id, {super.key});

  final String id;

  @override
  ConsumerState<SosAlertPage> createState() => _SosAlertPageState();
}

class _SosAlertPageState extends ConsumerState<SosAlertPage> {
  bool busy = false;
  String get path => '/sos/alerts/${widget.id}';

  Future<void> run(Future<void> Function(Api) action) async {
    if (busy) return;
    setState(() => busy = true);
    try {
      await action(ref.read(apiProvider));
    } catch (error) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(Copy.of(context)[sosErrorLabel(error)])),
      );
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final copy = Copy.of(context);
    final enabled = ref.watch(sosPilot);
    final signed = ref.watch(signedIn);
    if (enabled.valueOrNull == true && signed) {
      ref.listen(sosUpdates, (_, event) {
        if (event.hasValue &&
            (event.valueOrNull == null || event.valueOrNull?.id == widget.id)) {
          ref.invalidate(sosAlert(widget.id));
        }
      });
    }
    return Scaffold(
      appBar: AppBar(title: Text(copy['sos'])),
      body: enabled.valueOrNull == true && signed
          ? ref
                .watch(sosAlert(widget.id))
                .when(
                  data: (alert) => content(copy, alert),
                  loading: () =>
                      const Center(child: CircularProgressIndicator()),
                  error: (error, _) => Center(
                    child: Text(
                      copy[error is DioException &&
                              error.response?.statusCode == 404
                          ? 'sosAlertUnavailable'
                          : sosErrorLabel(error)],
                    ),
                  ),
                )
          : Center(
              child: Text(
                copy[enabled.valueOrNull == true ? 'signIn' : 'sosUnavailable'],
              ),
            ),
    );
  }

  Widget content(Copy copy, Json alert) {
    final role = alert['role'];
    final location = alert['location'] as Json?;
    final type = alert['type'] as String;
    final exact = location?['accuracyMeters'] == null;
    return ListView(
      padding: const EdgeInsets.all(20),
      children: [
        Text(
          copy['sos$type'],
          style: Theme.of(context).textTheme.headlineSmall,
        ),
        Text(copy['sos${alert['state']}']),
        if (type == 'DANGER') Text(copy['sosDangerOnly']),
        if (location != null) ...[
          const SizedBox(height: 12),
          Text(copy[exact ? 'sosExact' : 'sosApproximate']),
          SelectableText('${location['lat']}, ${location['lng']}'),
          if (exact)
            Align(
              alignment: AlignmentDirectional.centerStart,
              child: TextButton.icon(
                icon: const Icon(Icons.copy_outlined),
                label: Text(copy['sosCopyLocation']),
                onPressed: () => Clipboard.setData(
                  ClipboardData(text: '${location['lat']}, ${location['lng']}'),
                ),
              ),
            ),
        ],
        if (role == 'offer')
          FilledButton(
            onPressed: busy
                ? null
                : () => run((api) async {
                    await api.post('$path/accept', {}, withSession: true);
                    ref.invalidate(sosAlert(widget.id));
                  }),
            child: Text(copy['sosAccept']),
          ),
        if (role == 'requester' && type != 'DANGER')
          OutlinedButton.icon(
            icon: const Icon(Icons.camera_alt_outlined),
            onPressed: busy ? null : () => run(upload),
            label: Text(copy['sosAttachPhoto']),
          ),
        if (alert['photoAvailable'] == true)
          OutlinedButton(
            onPressed: busy ? null : () => run(viewPhoto),
            child: Text(copy['sosViewPhoto']),
          ),
        if (role == 'requester' || role == 'accepted')
          OutlinedButton(
            onPressed: busy
                ? null
                : () async {
                    if (!await confirm(copy, 'sosCloseConfirm') || !mounted) {
                      return;
                    }
                    await run((api) async {
                      await api.post('$path/close', {}, withSession: true);
                      if (!mounted) return;
                      ref.invalidate(sosWorkspace);
                      context.pop();
                    });
                  },
            child: Text(copy['sosClose']),
          ),
        if (alert['canReport'] == true)
          TextButton(
            onPressed: busy ? null : () => report(copy),
            child: Text(copy['sosAbuse']),
          ),
      ],
    );
  }

  Future<bool> confirm(Copy copy, String label) async =>
      await showDialog<bool>(
        context: context,
        builder: (context) => AlertDialog(
          title: Text(copy[label]),
          actions: [
            TextButton(
              onPressed: () => Navigator.pop(context, false),
              child: Text(MaterialLocalizations.of(context).cancelButtonLabel),
            ),
            FilledButton(
              onPressed: () => Navigator.pop(context, true),
              child: Text(MaterialLocalizations.of(context).okButtonLabel),
            ),
          ],
        ),
      ) ??
      false;

  Future<void> upload(Api api) async {
    const types = XTypeGroup(
      extensions: ['jpg', 'jpeg', 'png', 'heic'],
      uniformTypeIdentifiers: ['public.jpeg', 'public.png', 'public.heic'],
    );
    final file = await openFile(acceptedTypeGroups: [types]);
    if (file == null || !mounted) return;
    final size = await file.length();
    final type = switch (file.name.split('.').last.toLowerCase()) {
      'jpg' || 'jpeg' => 'image/jpeg',
      'png' => 'image/png',
      'heic' => 'image/heic',
      _ => null,
    };
    if (type == null || size <= 0 || size > 15 * 1024 * 1024) {
      throw const SosInputError('sosPhotoSize');
    }
    final target = await api.post('$path/photo', {
      'contentLength': size,
      'contentType': type,
    }, withSession: true);
    await api.dio.putUri<void>(
      Uri.parse(target['url'] as String),
      data: file.openRead(),
      options: Options(
        headers: {
          ...target['headers'] as Json,
          Headers.contentLengthHeader: size,
        },
      ),
    );
    await api.post('$path/photo/confirm', {}, withSession: true);
    if (mounted) feedback('sosPhotoAdded');
  }

  Future<void> viewPhoto(Api api) async {
    final link = await api.privateGet<Json>('$path/photo');
    final response = await api.dio.getUri<Uint8List>(
      Uri.parse(link['url'] as String),
      options: Options(responseType: ResponseType.bytes),
    );
    if (!mounted) return;
    final image = MemoryImage(response.data!);
    try {
      await showDialog<void>(
        context: context,
        builder: (context) => _SosPhotoDialog(widget.id, image),
      );
    } finally {
      await image.evict();
    }
  }

  Future<void> report(Copy copy) async {
    final reason = await showDialog<String>(
      context: context,
      builder: (context) => SimpleDialog(
        title: Text(copy['sosAbuse']),
        children: [
          for (final reason in ['FALSE_ALERT', 'HARASSMENT', 'UNSAFE_RESPONSE'])
            SimpleDialogOption(
              onPressed: () => Navigator.pop(context, reason),
              child: Text(copy['sos$reason']),
            ),
        ],
      ),
    );
    if (reason == null || !mounted) return;
    await run((api) async {
      await api.post('$path/abuse', {'reason': reason}, withSession: true);
      if (mounted) feedback('sosAbuseSent');
    });
  }

  void feedback(String key) {
    ScaffoldMessenger.of(
      context,
    ).showSnackBar(SnackBar(content: Text(Copy.of(context)[key])));
  }
}

class _SosPhotoDialog extends ConsumerWidget {
  const _SosPhotoDialog(this.id, this.photo);

  final String id;
  final MemoryImage photo;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final copy = Copy.of(context);
    final alert = ref.watch(sosAlert(id));
    final permitted =
        ref.watch(signedIn) && alert.valueOrNull?['photoAvailable'] == true;
    return AlertDialog(
      title: Text(copy['sosViewPhoto']),
      content: permitted
          ? InteractiveViewer(child: Image(image: photo))
          : Text(copy['sosAlertUnavailable']),
      actions: [
        TextButton(
          onPressed: () => Navigator.pop(context),
          child: Text(MaterialLocalizations.of(context).closeButtonLabel),
        ),
      ],
    );
  }
}
