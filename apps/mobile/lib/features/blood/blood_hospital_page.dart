import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/api.dart';
import '../../core/i18n.dart';
import 'blood_data.dart';

class BloodHospitalPage extends ConsumerStatefulWidget {
  const BloodHospitalPage({super.key});

  @override
  ConsumerState<BloodHospitalPage> createState() => _BloodHospitalPageState();
}

class _BloodHospitalPageState extends ConsumerState<BloodHospitalPage> {
  bool busy = false;

  Future<void> post(String path, Json data) async {
    if (busy) return;
    final copy = Copy.of(context);
    setState(() => busy = true);
    try {
      await ref.read(apiProvider).post(path, data, withSession: true);
      if (mounted) {
        ref.invalidate(bloodRequests);
        ScaffoldMessenger.of(
          context,
        ).showSnackBar(SnackBar(content: Text(copy['bloodSaved'])));
      }
    } catch (_) {
      if (mounted) {
        ScaffoldMessenger.of(
          context,
        ).showSnackBar(SnackBar(content: Text(copy['error'])));
      }
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final copy = Copy.of(context);
    return Scaffold(
      appBar: AppBar(title: Text(copy['bloodHospitalWorkspace'])),
      body: ref
          .watch(bloodHospitals)
          .when(
            loading: () => const Center(child: CircularProgressIndicator()),
            error: (_, _) => Center(child: Text(copy['error'])),
            data: (hospitals) {
              if (hospitals.isEmpty) {
                return Center(child: Text(copy['bloodHospitalRequired']));
              }
              return ListView(
                padding: const EdgeInsets.all(20),
                children: [
                  FilledButton(
                    onPressed: busy
                        ? null
                        : () async {
                            final data = await showDialog<Json>(
                              context: context,
                              builder: (context) =>
                                  _BloodRequestDialog(hospitals),
                            );
                            if (mounted && data != null) {
                              await post('/blood/requests', data);
                            }
                          },
                    child: Text(copy['bloodNewRequest']),
                  ),
                  OutlinedButton(
                    onPressed: busy
                        ? null
                        : () async {
                            final code = await showDialog<String>(
                              context: context,
                              builder: (context) =>
                                  const _ConfirmBloodDonation(),
                            );
                            if (mounted && code != null) {
                              await post('/blood/responses/$code/complete', {
                                'medicalScreeningCompleted': true,
                              });
                            }
                          },
                    child: Text(copy['bloodRecordDonation']),
                  ),
                  if (busy) const LinearProgressIndicator(),
                  ...ref
                      .watch(bloodRequests)
                      .when(
                        loading: () => [const LinearProgressIndicator()],
                        error: (_, _) => [
                          TextButton(
                            onPressed: () => ref.invalidate(bloodRequests),
                            child: Text(copy['retry']),
                          ),
                        ],
                        data: (values) => [
                          if (values.isEmpty) Text(copy['empty']),
                          for (final request in values)
                            requestTile(copy, request),
                        ],
                      ),
                ],
              );
            },
          ),
    );
  }

  Widget requestTile(Copy copy, Json request) {
    final active =
        request['closedAt'] == null &&
        DateTime.parse(request['expiresAt'] as String).isAfter(DateTime.now());
    final hospital = (request['hospital'] as Json)['payee'] as Json;
    final count = (request['_count'] as Json)['responses'] as int;
    return ListTile(
      contentPadding: EdgeInsets.zero,
      title: Text(
        '${hospital['name']} · ${bloodGroups[request['bloodGroup']]}',
      ),
      subtitle: Text('${copy['bloodResponses']} $count / ${request['needed']}'),
      trailing: active
          ? TextButton(
              onPressed: busy
                  ? null
                  : () => post('/blood/requests/${request['id']}/close', {}),
              child: Text(copy['bloodCloseRequest']),
            )
          : Text(copy['bloodRequestUnavailable']),
    );
  }
}

class _BloodRequestDialog extends StatefulWidget {
  const _BloodRequestDialog(this.hospitals);
  final List<Json> hospitals;

  @override
  State<_BloodRequestDialog> createState() => _BloodRequestDialogState();
}

class _BloodRequestDialogState extends State<_BloodRequestDialog> {
  late String? hospital = widget.hospitals.length == 1
      ? widget.hospitals.single['id'] as String
      : null;
  String? group;
  int? needed;
  int duration = 24;

  @override
  Widget build(BuildContext context) {
    final copy = Copy.of(context);
    return AlertDialog(
      title: Text(copy['bloodNewRequest']),
      content: SingleChildScrollView(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            DropdownButtonFormField<String>(
              isExpanded: true,
              initialValue: hospital,
              decoration: InputDecoration(
                labelText: copy['bloodHospitalWorkspace'],
              ),
              items: [
                for (final row in widget.hospitals)
                  DropdownMenuItem(
                    value: row['id'] as String,
                    child: Text((row['payee'] as Json)['name'] as String),
                  ),
              ],
              onChanged: (value) => setState(() => hospital = value),
            ),
            const SizedBox(height: 8),
            DropdownButtonFormField<String>(
              initialValue: group,
              decoration: InputDecoration(labelText: copy['bloodGroup']),
              items: [
                for (final option in bloodGroups.entries)
                  DropdownMenuItem(
                    value: option.key,
                    child: Text(option.value),
                  ),
              ],
              onChanged: (value) => setState(() => group = value),
            ),
            const SizedBox(height: 8),
            TextField(
              maxLength: 3,
              keyboardType: TextInputType.number,
              decoration: InputDecoration(labelText: copy['bloodNeeded']),
              onChanged: (value) =>
                  setState(() => needed = int.tryParse(value)),
            ),
            DropdownButtonFormField<int>(
              initialValue: duration,
              decoration: InputDecoration(
                labelText: copy['bloodDurationHours'],
              ),
              items: [
                for (final option in [6, 12, 24, 48, 72, 168])
                  DropdownMenuItem(value: option, child: Text('$option')),
              ],
              onChanged: (value) =>
                  setState(() => duration = value ?? duration),
            ),
          ],
        ),
      ),
      actions: [
        TextButton(
          onPressed: () => Navigator.pop(context),
          child: Text(MaterialLocalizations.of(context).cancelButtonLabel),
        ),
        FilledButton(
          onPressed:
              hospital == null ||
                  group == null ||
                  needed == null ||
                  needed! < 1 ||
                  needed! > 100
              ? null
              : () => Navigator.pop(context, {
                  'hospitalId': hospital,
                  'bloodGroup': group,
                  'needed': needed,
                  'expiresInHours': duration,
                }),
          child: Text(copy['bloodPublish']),
        ),
      ],
    );
  }
}

class _ConfirmBloodDonation extends StatefulWidget {
  const _ConfirmBloodDonation();

  @override
  State<_ConfirmBloodDonation> createState() => _ConfirmBloodDonationState();
}

class _ConfirmBloodDonationState extends State<_ConfirmBloodDonation> {
  String code = '';
  bool screened = false;

  @override
  Widget build(BuildContext context) {
    final copy = Copy.of(context);
    final valid = RegExp(
      r'^[0-9a-fA-F]{8}(-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}$',
    ).hasMatch(code);
    return AlertDialog(
      title: Text(copy['bloodRecordDonation']),
      content: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          TextField(
            maxLength: 36,
            autocorrect: false,
            decoration: InputDecoration(labelText: copy['bloodCode']),
            onChanged: (value) => setState(() => code = value.trim()),
          ),
          CheckboxListTile(
            contentPadding: EdgeInsets.zero,
            value: screened,
            title: Text(copy['bloodScreeningConfirmed']),
            onChanged: (value) => setState(() => screened = value == true),
          ),
        ],
      ),
      actions: [
        TextButton(
          onPressed: () => Navigator.pop(context),
          child: Text(MaterialLocalizations.of(context).cancelButtonLabel),
        ),
        FilledButton(
          onPressed: valid && screened
              ? () => Navigator.pop(context, code.toLowerCase())
              : null,
          child: Text(MaterialLocalizations.of(context).okButtonLabel),
        ),
      ],
    );
  }
}
