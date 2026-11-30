import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../core/api.dart';
import '../../core/i18n.dart';
import '../../core/store.dart';
import '../prayer/prayer_page.dart';
import '../sos/sos_data.dart';

final signedIn = StateProvider<bool>((ref) => false);

class SettingsPage extends ConsumerWidget {
  const SettingsPage({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final copy = Copy.of(context);
    final locale = ref.watch(language);
    final size = ref.watch(fontSize);
    final authenticated = ref.watch(signedIn);
    return ListView(
      padding: const EdgeInsets.all(20),
      children: [
        DropdownButtonFormField<String>(
          initialValue: locale,
          decoration: InputDecoration(labelText: copy['language']),
          items: const [
            DropdownMenuItem(value: 'uz-Latn', child: Text('O‘zbekcha')),
            DropdownMenuItem(value: 'uz-Cyrl', child: Text('Ўзбекча')),
            DropdownMenuItem(value: 'ru', child: Text('Русский')),
          ],
          onChanged: (value) {
            if (value != null) ref.read(language.notifier).set(value);
          },
        ),
        const SizedBox(height: 12),
        DropdownButtonFormField<int>(
          initialValue: size,
          decoration: InputDecoration(labelText: copy['fontSize']),
          items: [
            for (final (index, label) in ['normal', 'large', 'extra'].indexed)
              DropdownMenuItem(value: index, child: Text(copy[label])),
          ],
          onChanged: (value) {
            if (value != null) ref.read(fontSize.notifier).set(value);
          },
        ),
        const SizedBox(height: 12),
        const CityPicker(),
        ListTile(
          leading: const Icon(Icons.notifications_none),
          title: Text(copy['notify']),
          onTap: () => context.push('/reminders'),
        ),
        ListTile(
          leading: const Icon(Icons.people_outline),
          title: Text(copy['volunteers']),
          onTap: () => context.push('/volunteers'),
        ),
        ListTile(
          leading: const Icon(Icons.bloodtype_outlined),
          title: Text(copy['blood']),
          onTap: () => context.push('/blood'),
        ),
        ListTile(
          leading: const Icon(Icons.balance_outlined),
          title: Text(copy['inheritance']),
          onTap: () => context.push('/inheritance'),
        ),
        ListTile(
          leading: const Icon(Icons.event_available_outlined),
          title: Text(copy['hashar']),
          onTap: () => context.push('/hashar'),
        ),
        if (sosPilotBuild && ref.watch(sosPilot).valueOrNull == true)
          ListTile(
            leading: const Icon(Icons.sos),
            title: Text(copy['sos']),
            onTap: () => context.push('/sos'),
          ),
        ListTile(
          leading: const Icon(Icons.person_outline),
          title: Text(copy[authenticated ? 'signOut' : 'signIn']),
          onTap: () async {
            if (!authenticated) {
              await context.push('/login');
              return;
            }
            ref.read(signedIn.notifier).state = false;
            try {
              await ref.read(apiProvider).logout();
            } catch (_) {
              if (context.mounted) {
                ScaffoldMessenger.of(
                  context,
                ).showSnackBar(SnackBar(content: Text(copy['error'])));
              }
            }
          },
        ),
        ListTile(
          leading: const Icon(Icons.info_outline),
          title: Text(copy['about']),
          subtitle: Text(copy['aboutText']),
        ),
      ],
    );
  }
}

class LoginPage extends ConsumerStatefulWidget {
  const LoginPage({super.key});

  @override
  ConsumerState<LoginPage> createState() => _LoginPageState();
}

class _LoginPageState extends ConsumerState<LoginPage> {
  final phone = TextEditingController(text: '+998');
  final code = TextEditingController();
  bool sent = false;
  bool busy = false;
  bool failed = false;

  @override
  void dispose() {
    phone.dispose();
    code.dispose();
    super.dispose();
  }

  Future<void> submit() async {
    setState(() {
      busy = true;
      failed = false;
    });
    try {
      final api = ref.read(apiProvider);
      if (!sent) {
        await api.post('/auth/otp', {'phone': phone.text.trim()});
        if (mounted) setState(() => sent = true);
      } else {
        await api.login(phone.text.trim(), code.text.trim());
        if (!mounted) return;
        ref.read(signedIn.notifier).state = true;
        context.pop();
      }
    } catch (_) {
      if (mounted) setState(() => failed = true);
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final copy = Copy.of(context);
    return Scaffold(
      appBar: AppBar(title: Text(copy['signIn'])),
      body: ListView(
        padding: const EdgeInsets.all(20),
        children: [
          TextField(
            controller: phone,
            keyboardType: TextInputType.phone,
            readOnly: sent,
            decoration: InputDecoration(labelText: copy['phone']),
          ),
          if (sent)
            TextField(
              controller: code,
              keyboardType: TextInputType.number,
              autofillHints: const [AutofillHints.oneTimeCode],
              decoration: InputDecoration(labelText: copy['otp']),
            ),
          const SizedBox(height: 16),
          FilledButton(
            onPressed: busy ? null : submit,
            child: Text(copy[sent ? 'signIn' : 'getOtp']),
          ),
          if (sent)
            TextButton(
              onPressed: busy
                  ? null
                  : () => setState(() {
                      sent = false;
                      code.clear();
                    }),
              child: Text(copy['reset']),
            ),
          if (failed) Text(copy['error']),
        ],
      ),
    );
  }
}
