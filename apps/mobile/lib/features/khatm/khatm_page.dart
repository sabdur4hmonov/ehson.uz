import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:url_launcher/url_launcher.dart';

import '../../core/api.dart';
import '../../core/i18n.dart';
import '../settings/settings_page.dart';

const webAddress = String.fromEnvironment(
  'EHSON_WEB_URL',
  defaultValue: 'https://ehson.uz',
);
typedef Group = ({String id, String? invite});

final groups = FutureProvider.autoDispose<List<dynamic>>(
  (ref) => ref.watch(apiProvider).get('/khatms', cacheable: false),
);
final notices = FutureProvider.autoDispose<List<dynamic>>((ref) async {
  if (!ref.watch(signedIn)) return [];
  return ref.watch(apiProvider).privateGet('/khatms/notices');
});
final groupDetail = FutureProvider.autoDispose.family<Json, Group>((
  ref,
  group,
) {
  final path = Uri(
    path: '/khatms/${group.id}',
    queryParameters: {if (group.invite != null) 'invite': group.invite!},
  ).toString();
  final api = ref.watch(apiProvider);
  return ref.watch(signedIn)
      ? api.privateGet(path)
      : api.get(path, cacheable: false);
});

String groupPath(String id, [String? invite]) => Uri(
  path: '/xatm/$id',
  queryParameters: {'invite': ?invite},
).toString();

Future<String?> chooseDeadline(BuildContext context) async {
  final today = DateUtils.dateOnly(DateTime.now());
  final date = await showDatePicker(
    context: context,
    firstDate: today.add(const Duration(days: 1)),
    initialDate: today.add(const Duration(days: 7)),
    lastDate: DateTime(today.year + 2, today.month, today.day),
  );
  return date == null
      ? null
      : DateTime.utc(date.year, date.month, date.day, 18, 59).toIso8601String();
}

class KhatmPage extends ConsumerWidget {
  const KhatmPage({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final copy = Copy.of(context);
    final authenticated = ref.watch(signedIn);
    return Scaffold(
      appBar: AppBar(title: Text(copy['khatm'])),
      body: ListView(
        padding: const EdgeInsets.all(20),
        children: [
          FilledButton(
            onPressed: () =>
                context.push(authenticated ? '/xatm/create' : '/login'),
            child: Text(copy[authenticated ? 'khatmCreate' : 'signIn']),
          ),
          const _OpenInvite(),
          ...ref
              .watch(notices)
              .when(
                loading: () => const <Widget>[],
                error: (_, _) => <Widget>[Text(copy['error'])],
                data: (data) => [
                  for (final item in data.cast<Json>())
                    ListTile(
                      title: Text(copy['khatmComplete']),
                      subtitle: Text(
                        (item['khatm'] as Json)['title'] as String,
                      ),
                      trailing: IconButton(
                        tooltip: copy['khatmDone'],
                        icon: const Icon(Icons.check),
                        onPressed: () async {
                          try {
                            await ref
                                .read(apiProvider)
                                .post(
                                  '/khatms/notices/${item['khatmId']}/read',
                                  {},
                                  withSession: true,
                                );
                            if (context.mounted) ref.invalidate(notices);
                          } catch (_) {
                            if (context.mounted) showKhatmError(context);
                          }
                        },
                      ),
                    ),
                ],
              ),
          ...ref
              .watch(groups)
              .when(
                loading: () => const <Widget>[LinearProgressIndicator()],
                error: (_, _) => <Widget>[Text(copy['error'])],
                data: (data) => [
                  if (data.isEmpty) Text(copy['empty']),
                  for (final item in data.cast<Json>())
                    ListTile(
                      title: Text(item['title'] as String),
                      subtitle: Text(item['intention'] as String),
                      onTap: () =>
                          context.push(groupPath(item['id'] as String)),
                    ),
                ],
              ),
        ],
      ),
    );
  }
}

class _OpenInvite extends StatefulWidget {
  const _OpenInvite();
  @override
  State<_OpenInvite> createState() => _OpenInviteState();
}

class _OpenInviteState extends State<_OpenInvite> {
  final entry = TextEditingController();
  @override
  void dispose() {
    entry.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final copy = Copy.of(context);
    return TextField(
      controller: entry,
      decoration: InputDecoration(
        labelText: copy['khatmInvite'],
        suffixIcon: IconButton(
          tooltip: copy['khatmOpen'],
          icon: const Icon(Icons.arrow_forward),
          onPressed: () {
            final url = Uri.tryParse(entry.text.trim());
            final parts = url?.pathSegments ?? [];
            if (parts.length != 2 ||
                parts.first != 'xatm' ||
                !RegExp(r'^[0-9a-fA-F-]{36}$').hasMatch(parts.last)) {
              showKhatmError(context);
              return;
            }
            context.push(groupPath(parts.last, url?.queryParameters['invite']));
          },
        ),
      ),
    );
  }
}

void showKhatmError(BuildContext context) {
  ScaffoldMessenger.of(
    context,
  ).showSnackBar(SnackBar(content: Text(Copy.of(context)['error'])));
}

class CreateKhatmPage extends ConsumerStatefulWidget {
  const CreateKhatmPage({super.key});
  @override
  ConsumerState<CreateKhatmPage> createState() => _CreateKhatmPageState();
}

class _CreateKhatmPageState extends ConsumerState<CreateKhatmPage> {
  final title = TextEditingController();
  final intention = TextEditingController();
  bool private = false;
  bool busy = false;
  @override
  void dispose() {
    title.dispose();
    intention.dispose();
    super.dispose();
  }

  Future<void> create() async {
    if (title.text.trim().isEmpty || intention.text.trim().isEmpty) {
      showKhatmError(context);
      return;
    }
    final deadline = await chooseDeadline(context);
    if (!mounted || deadline == null) return;
    setState(() => busy = true);
    try {
      final group = await ref.read(apiProvider).post('/khatms', {
        'title': title.text.trim(),
        'intention': intention.text.trim(),
        'visibility': private ? 'INVITE' : 'PUBLIC',
        'deadline': deadline,
      }, withSession: true);
      if (!mounted) return;
      ref.invalidate(groups);
      context.pushReplacement(
        groupPath(group['id'] as String, group['inviteCode'] as String),
      );
    } catch (_) {
      if (mounted) showKhatmError(context);
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final copy = Copy.of(context);
    return Scaffold(
      appBar: AppBar(title: Text(copy['khatmCreate'])),
      body: ListView(
        padding: const EdgeInsets.all(20),
        children: [
          TextField(
            controller: title,
            maxLength: 120,
            decoration: InputDecoration(labelText: copy['khatmTitle']),
          ),
          TextField(
            controller: intention,
            maxLength: 240,
            decoration: InputDecoration(labelText: copy['khatmIntention']),
          ),
          SwitchListTile(
            title: Text(copy['khatmPrivate']),
            value: private,
            onChanged: busy ? null : (value) => setState(() => private = value),
          ),
          FilledButton(
            onPressed: busy ? null : create,
            child: Text(copy['khatmCreate']),
          ),
        ],
      ),
    );
  }
}

class KhatmDetailPage extends ConsumerStatefulWidget {
  const KhatmDetailPage(this.group, {super.key});
  final Group group;
  @override
  ConsumerState<KhatmDetailPage> createState() => _KhatmDetailPageState();
}

class _KhatmDetailPageState extends ConsumerState<KhatmDetailPage> {
  bool busy = false;

  Future<void> post(String suffix, Json body, {bool next = false}) async {
    if (busy) return;
    setState(() => busy = true);
    try {
      final result = await ref
          .read(apiProvider)
          .post('/khatms/${widget.group.id}$suffix', body, withSession: true);
      if (!mounted) return;
      ref.invalidate(groupDetail(widget.group));
      ref.invalidate(groups);
      ref.invalidate(notices);
      if (next) {
        context.pushReplacement(
          groupPath(result['id'] as String, result['inviteCode'] as String),
        );
      }
    } catch (_) {
      if (mounted) showKhatmError(context);
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final copy = Copy.of(context);
    final signed = ref.watch(signedIn);
    return Scaffold(
      appBar: AppBar(title: Text(copy['khatm'])),
      body: ref
          .watch(groupDetail(widget.group))
          .when(
            loading: () => const Center(child: CircularProgressIndicator()),
            error: (_, _) => Center(child: Text(copy['error'])),
            data: (group) {
              final deadline = DateTime.parse(group['deadline'] as String);
              final completed = group['completedAt'] != null;
              final active = !completed && deadline.isAfter(DateTime.now());
              final code =
                  group['inviteCode'] as String? ?? widget.group.invite;
              final link = Uri.parse(
                webAddress,
              ).resolve(groupPath(widget.group.id, code));
              final reading = group['readingUrl'] as String?;
              return ListView(
                padding: const EdgeInsets.all(20),
                children: [
                  Text(
                    group['title'] as String,
                    style: Theme.of(context).textTheme.headlineSmall,
                  ),
                  Text(group['intention'] as String),
                  Text(
                    MaterialLocalizations.of(
                      context,
                    ).formatMediumDate(deadline.toLocal()),
                  ),
                  if (completed) Text(copy['khatmComplete']),
                  if (reading != null)
                    TextButton(
                      onPressed: () => launchUrl(Uri.parse(reading)),
                      child: Text(copy['khatmRead']),
                    )
                  else if (group['reviewStatus'] == 'PENDING_EXPERTISE')
                    Text(copy['review']),
                  if (group['visibility'] == 'PUBLIC' || code != null)
                    Wrap(
                      children: [
                        OutlinedButton(
                          onPressed: () => Clipboard.setData(
                            ClipboardData(text: link.toString()),
                          ),
                          child: Text(copy['khatmCopy']),
                        ),
                        OutlinedButton(
                          onPressed: () => launchUrl(
                            Uri.https('t.me', '/share/url', {
                              'url': link.toString(),
                            }),
                          ),
                          child: Text(copy['khatmShare']),
                        ),
                      ],
                    ),
                  if (!signed && active)
                    FilledButton(
                      onPressed: () => context.push('/login'),
                      child: Text(copy['signIn']),
                    ),
                  if (completed && group['owner'] == true)
                    FilledButton(
                      onPressed: busy
                          ? null
                          : () async {
                              final date = await chooseDeadline(context);
                              if (mounted && date != null) {
                                await post('/rounds', {
                                  'deadline': date,
                                }, next: true);
                              }
                            },
                      child: Text(copy['khatmNext']),
                    ),
                  for (final part in (group['parts'] as List).cast<Json>())
                    ListTile(
                      title: Text('${copy['khatmJuz']} ${part['juz']}'),
                      subtitle: Text(
                        copy[switch (part['status']) {
                          'DONE' => 'khatmDone',
                          'TAKEN' => 'khatmTaken',
                          _ => 'khatmFree',
                        }],
                      ),
                      trailing:
                          active &&
                              signed &&
                              (part['status'] == 'FREE' ||
                                  part['status'] == 'TAKEN' &&
                                      part['mine'] == true)
                          ? TextButton(
                              onPressed: busy
                                  ? null
                                  : () => post(
                                      '/parts/${part['juz']}/${part['status'] == 'FREE' ? 'take' : 'done'}',
                                      {
                                        if (widget.group.invite != null)
                                          'invite': widget.group.invite,
                                      },
                                    ),
                              child: Text(
                                copy[part['status'] == 'FREE'
                                    ? 'khatmTake'
                                    : 'khatmDone'],
                              ),
                            )
                          : null,
                    ),
                ],
              );
            },
          ),
    );
  }
}
