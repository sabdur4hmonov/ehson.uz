import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:url_launcher/url_launcher.dart';

import '../../core/api.dart';
import '../../core/i18n.dart';
import '../settings/settings_page.dart';
import 'sos_data.dart';

class SosPage extends ConsumerStatefulWidget {
  const SosPage({super.key});

  @override
  ConsumerState<SosPage> createState() => _SosPageState();
}

class _SosPageState extends ConsumerState<SosPage> {
  bool medicalDialerOpened = false;
  bool womenOnly = false;
  bool busy = false;
  String type = 'MEDICAL';

  Future<void> run(Future<void> Function(Api) action) async {
    if (busy) return;
    setState(() => busy = true);
    try {
      await action(ref.read(apiProvider));
      if (mounted) ref.invalidate(sosWorkspace);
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
    return Scaffold(
      appBar: AppBar(title: Text(copy['sos'])),
      body: ref
          .watch(sosPilot)
          .when(
            data: (enabled) => enabled
                ? buildPilot(copy)
                : Center(child: Text(copy['sosUnavailable'])),
            loading: () => const Center(child: CircularProgressIndicator()),
            error: (_, _) => Center(
              child: TextButton(
                onPressed: () => ref.invalidate(sosPilot),
                child: Text(copy['error']),
              ),
            ),
          ),
    );
  }

  Widget buildPilot(Copy copy) {
    final authenticated = ref.watch(signedIn);
    return ListView(
      padding: const EdgeInsets.all(20),
      children: [
        Text(
          copy['sosEmergency'],
          style: Theme.of(context).textTheme.titleLarge,
        ),
        Wrap(
          spacing: 8,
          children: [
            for (final number in ['103', '102', '112'])
              OutlinedButton.icon(
                icon: const Icon(Icons.call),
                label: Text(number),
                onPressed: busy
                    ? null
                    : () => run((_) async {
                        final opened = await launchUrl(
                          Uri(scheme: 'tel', path: number),
                          mode: LaunchMode.externalApplication,
                        );
                        if (!opened) throw const SosInputError('sosDialFailed');
                        if (number == '103' && mounted) {
                          setState(() => medicalDialerOpened = true);
                        }
                      }),
              ),
          ],
        ),
        if (!authenticated)
          FilledButton(
            onPressed: () => context.push('/login'),
            child: Text(copy['signIn']),
          )
        else
          ...ref
              .watch(sosWorkspace)
              .when(
                data: (workspace) => buildWorkspace(copy, workspace),
                loading: () => [
                  const Center(child: CircularProgressIndicator()),
                ],
                error: (error, _) => [
                  Text(copy[sosErrorLabel(error)]),
                  TextButton(
                    onPressed: () => ref.invalidate(sosWorkspace),
                    child: Text(copy['sosRefresh']),
                  ),
                ],
              ),
      ],
    );
  }

  List<Widget> buildWorkspace(Copy copy, SosWorkspace workspace) {
    ref.listen(sosUpdates, (_, event) {
      if (event.hasValue) ref.invalidate(sosWorkspace);
    });
    final active = workspace.active;
    final enoughContacts = workspace.contacts.length >= 3;
    final available =
        workspace.availableUntil?.isAfter(DateTime.now()) ?? false;
    return [
      if (active != null)
        alertTile(copy, active, copy['sosMyAlert'])
      else ...[
        const SizedBox(height: 16),
        DropdownButtonFormField<String>(
          initialValue: type,
          decoration: InputDecoration(labelText: copy['sosType']),
          items: [
            for (final value in ['MEDICAL', 'STRANDED', 'LOST', 'DANGER'])
              DropdownMenuItem(value: value, child: Text(copy['sos$value'])),
          ],
          onChanged: busy
              ? null
              : (value) {
                  if (value != null) setState(() => type = value);
                },
        ),
        if (type != 'DANGER')
          SwitchListTile(
            contentPadding: EdgeInsets.zero,
            title: Text(copy['sosWomenOnly']),
            value: womenOnly,
            onChanged: busy
                ? null
                : (value) => setState(() => womenOnly = value),
          ),
        if (type == 'MEDICAL') Text(copy['sosMedicalFirst']),
        if (type == 'DANGER') Text(copy['sosDangerOnly']),
        if (!enoughContacts) Text(copy['sosContactRequirement']),
        FilledButton.icon(
          onPressed:
              busy ||
                  !enoughContacts ||
                  (type == 'MEDICAL' && !medicalDialerOpened)
              ? null
              : () => run((api) async {
                  final alert = await api.post('/sos/alerts', {
                    ...await sosPoint(),
                    'type': type,
                    'womenOnly': type != 'DANGER' && womenOnly,
                    if (type == 'MEDICAL') 'medicalCallSelected': true,
                  }, withSession: true);
                  if (mounted) {
                    setState(() => medicalDialerOpened = false);
                    context.push('/sos/alerts/${alert['id']}');
                  }
                }),
          icon: const Icon(Icons.location_on_outlined),
          label: Text(copy['sosSend']),
        ),
      ],
      const Divider(),
      Text(copy['sosInbox'], style: Theme.of(context).textTheme.titleLarge),
      if (workspace.inbox.isEmpty) Text(copy['sosNoAlerts']),
      for (final item in workspace.inbox)
        alertTile(
          copy,
          item['alert'] as Json,
          copy[item['kind'] == 'TRUSTED' ? 'sosTrustedNotice' : 'sosOffer'],
        ),
      if (workspace.canVolunteer) ...[
        const Divider(),
        Text(copy['sosAvailableHelp']),
        OutlinedButton(
          onPressed: busy
              ? null
              : () => run((api) async {
                  if (available) {
                    await api.privateDelete('/sos/availability');
                  } else {
                    await api.post(
                      '/sos/availability',
                      await sosPoint(),
                      withSession: true,
                    );
                  }
                }),
          child: Text(copy[available ? 'sosStopAvailable' : 'sosAvailable']),
        ),
      ],
      const Divider(),
      Text(copy['sosContacts'], style: Theme.of(context).textTheme.titleLarge),
      for (final person in workspace.contacts)
        personTile(
          copy,
          person['alias'] as String,
          person['contactId'] as String,
        ),
      if (workspace.contacts.length < 5)
        OutlinedButton(
          onPressed: busy ? null : () => editContact(copy, invite: true),
          child: Text(copy['sosInvite']),
        ),
      OutlinedButton(
        onPressed: busy ? null : () => editContact(copy, invite: false),
        child: Text(copy['sosConfirmInvite']),
      ),
      if (workspace.trustedBy.isNotEmpty) ...[
        Text(
          copy['sosTrustedBy'],
          style: Theme.of(context).textTheme.titleMedium,
        ),
        for (final person in workspace.trustedBy)
          personTile(
            copy,
            person['name'] as String,
            person['ownerId'] as String,
            received: true,
          ),
      ],
    ];
  }

  Widget alertTile(Copy copy, Json alert, String label) => ListTile(
    contentPadding: EdgeInsets.zero,
    title: Text(copy['sos${alert['type']}']),
    subtitle: Text(label),
    trailing: const Icon(Icons.chevron_right),
    onTap: () => context.push('/sos/alerts/${alert['id']}'),
  );

  Widget personTile(
    Copy copy,
    String name,
    String id, {
    bool received = false,
  }) => ListTile(
    contentPadding: EdgeInsets.zero,
    title: Text(name),
    trailing: IconButton(
      icon: const Icon(Icons.person_remove_outlined),
      tooltip: copy['sosRemoveContact'],
      onPressed: busy
          ? null
          : () => run(
              (api) => api.privateDelete(
                received ? '/sos/contacts/trusted-by/$id' : '/sos/contacts/$id',
              ),
            ),
    ),
  );

  Future<void> editContact(Copy copy, {required bool invite}) async {
    final label = copy[invite ? 'sosAlias' : 'sosInviteCode'];
    var entered = '';
    final value = await showDialog<String>(
      context: context,
      builder: (context) => AlertDialog(
        title: Text(label),
        content: TextFormField(
          autofocus: true,
          maxLength: invite ? 50 : 32,
          autocorrect: false,
          onChanged: (input) => entered = input.trim(),
          textInputAction: TextInputAction.done,
          decoration: InputDecoration(labelText: label),
          onFieldSubmitted: (input) => Navigator.pop(context, input.trim()),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(context),
            child: Text(MaterialLocalizations.of(context).cancelButtonLabel),
          ),
          FilledButton(
            onPressed: () => Navigator.pop(context, entered),
            child: Text(MaterialLocalizations.of(context).okButtonLabel),
          ),
        ],
      ),
    );
    if (!mounted || value == null || value.length < 2) return;
    await run((api) async {
      if (!invite) {
        await api.post('/sos/contacts/confirm', {
          'code': value,
        }, withSession: true);
        return;
      }
      final result = await api.post('/sos/contacts/invites', {
        'alias': value,
      }, withSession: true);
      if (!mounted) return;
      final code = result['code'] as String;
      await showDialog<void>(
        context: context,
        builder: (context) => AlertDialog(
          title: Text(copy['sosInviteCode']),
          content: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              Text(copy['sosShareCode']),
              const SizedBox(height: 12),
              SelectableText(code),
            ],
          ),
          actions: [
            TextButton(
              onPressed: () async {
                await Clipboard.setData(ClipboardData(text: code));
                if (context.mounted) Navigator.pop(context);
              },
              child: Text(copy['sosCopyCode']),
            ),
          ],
        ),
      );
    });
  }
}
