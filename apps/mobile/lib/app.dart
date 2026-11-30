import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_localizations/flutter_localizations.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:timezone/timezone.dart' as tz;

import 'core/i18n.dart';
import 'core/reminders.dart';
import 'core/store.dart';
import 'features/bakery/bakery_page.dart';
import 'features/blood/blood_hospital_page.dart';
import 'features/blood/blood_page.dart';
import 'features/charity/application_page.dart';
import 'features/charity/charity.dart';
import 'features/charity/giving_options_page.dart';
import 'features/dhikr/dhikr.dart';
import 'features/hashar/hashar_page.dart';
import 'features/inheritance/inheritance_page.dart';
import 'features/khatm/khatm_page.dart';
import 'features/mosques/mosques.dart';
import 'features/natura/natura_page.dart';
import 'features/prayer/prayer_page.dart';
import 'features/prayer/prayer_config.dart';
import 'features/prayer/prayer_widget.dart';
import 'features/prayer_focus/focus_page.dart';
import 'features/prayer_focus/focus_platform.dart';
import 'features/prayer_focus/focus_settings.dart';
import 'features/prayer_focus/rakah_page.dart';
import 'features/qazo/qazo_page.dart';
import 'features/qazo/worship_ledger.dart';
import 'features/ramadan/ramadan_page.dart';
import 'features/settings/settings_page.dart';
import 'features/sos/sos_alert_page.dart';
import 'features/sos/sos_data.dart';
import 'features/sos/sos_page.dart';
import 'features/sponsorship/sponsorship_page.dart';
import 'features/volunteers/volunteer_page.dart';
import 'features/zakat/zakat_page.dart';

const navigation = ['home', 'prayer', 'charity', 'dhikr', 'more'];
const paths = ['/', '/prayer', '/charity', '/dhikr', '/more'];

final routerProvider = Provider<GoRouter>((ref) {
  final router = GoRouter(
    routes: [
      ShellRoute(
        builder: (context, state, child) => MainShell(state.uri.path, child),
        routes: [
          GoRoute(path: '/', builder: (_, _) => const HomePage()),
          GoRoute(path: '/prayer', builder: (_, _) => const PrayerPage()),
          GoRoute(path: '/charity', builder: (_, _) => const CharityPage()),
          GoRoute(path: '/dhikr', builder: (_, _) => const DhikrPage()),
          GoRoute(path: '/more', builder: (_, _) => const SettingsPage()),
        ],
      ),
      GoRoute(path: '/qibla', builder: (_, _) => const QiblaPage()),
      GoRoute(path: '/reminders', builder: (_, _) => const RemindersPage()),
      GoRoute(path: '/zakat', builder: (_, _) => const ZakatPage()),
      GoRoute(path: '/inheritance', builder: (_, _) => const InheritancePage()),
      GoRoute(path: '/mosques', builder: (_, _) => const MosquesPage()),
      GoRoute(path: '/login', builder: (_, _) => const LoginPage()),
      GoRoute(path: '/application', builder: (_, _) => const ApplicationPage()),
      GoRoute(path: '/sponsorship', builder: (_, _) => const SponsorshipPage()),
      GoRoute(path: '/volunteers', builder: (_, _) => const VolunteerPage()),
      GoRoute(path: '/hashar', builder: (_, _) => const HasharPage()),
      GoRoute(
        path: '/sos',
        builder: (_, _) => const SosPage(),
        routes: [
          GoRoute(
            path: 'alerts/:id',
            builder: (_, state) => SosAlertPage(state.pathParameters['id']!),
          ),
        ],
      ),
      GoRoute(path: '/ramadan', builder: (_, _) => const RamadanPage()),
      GoRoute(path: '/qazo', builder: (_, _) => const QazoPage()),
      GoRoute(
        path: '/prayer-focus',
        builder: (_, _) => const PrayerFocusPage(),
      ),
      GoRoute(
        path: '/prayer-focus/counter',
        builder: (_, _) => const RakahPage(),
      ),
      GoRoute(
        path: '/prayer-focus/:day/:prayer',
        builder: (_, state) => PrayerFocusAlertPage(
          day: state.pathParameters['day']!,
          prayer: state.pathParameters['prayer']!,
        ),
      ),
      GoRoute(path: '/giving', builder: (_, _) => const GivingOptionsPage()),
      GoRoute(path: '/bakery', builder: (_, _) => const BakeryPage()),
      GoRoute(path: '/natura', builder: (_, _) => const NaturaPage()),
      GoRoute(
        path: '/blood',
        builder: (_, _) => const BloodPage(),
        routes: [
          GoRoute(
            path: 'hospital',
            builder: (_, _) => const BloodHospitalPage(),
          ),
        ],
      ),
      GoRoute(
        path: '/giving/:id',
        builder: (_, state) => GivingGroupPage(state.pathParameters['id']!),
      ),
      GoRoute(path: '/xatm', builder: (_, _) => const KhatmPage()),
      GoRoute(path: '/xatm/create', builder: (_, _) => const CreateKhatmPage()),
      GoRoute(
        path: '/xatm/:id',
        builder: (_, state) => KhatmDetailPage((
          id: state.pathParameters['id']!,
          invite: state.uri.queryParameters['invite'],
        )),
      ),
      GoRoute(
        path: '/campaign/:id',
        builder: (_, state) => CampaignPage(state.pathParameters['id']!),
        routes: [
          GoRoute(
            path: 'donate',
            builder: (_, state) => DonatePage(
              state.pathParameters['id']!,
              fitrAmount: state.uri.queryParameters['fitr'],
              groupId: state.uri.queryParameters['group'],
            ),
          ),
        ],
      ),
    ],
  );
  ref.onDispose(router.dispose);
  return router;
});

class EhsonApp extends ConsumerWidget {
  const EhsonApp({super.key, this.copyDelegate = Copy.delegate});

  final LocalizationsDelegate<Copy> copyDelegate;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final tag = ref.watch(language);
    final locale = tag == 'ru'
        ? russian
        : tag == 'uz-Cyrl'
        ? cyrillic
        : latin;
    final size = ref.watch(fontSize);
    return MaterialApp.router(
      title: 'ehson.uz',
      debugShowCheckedModeBanner: !const bool.fromEnvironment(
        'STORE_SCREENSHOTS',
      ),
      theme: ThemeData(
        colorScheme: ColorScheme.fromSeed(seedColor: const Color(0xff1b6a4a)),
        scaffoldBackgroundColor: const Color(0xfff6faf7),
        useMaterial3: true,
        inputDecorationTheme: const InputDecorationTheme(
          border: OutlineInputBorder(),
        ),
      ),
      routerConfig: ref.watch(routerProvider),
      locale: locale,
      supportedLocales: supportedLocales,
      localizationsDelegates: [
        copyDelegate,
        ...GlobalMaterialLocalizations.delegates,
      ],
      builder: (context, child) {
        final media = MediaQuery.of(context);
        final factor = [1.0, 1.15, 1.3][size.clamp(0, 2).toInt()];
        return MediaQuery(
          data: media.copyWith(
            textScaler: _ScaledText(media.textScaler, factor),
          ),
          child: ReminderLifecycle(child: child ?? const SizedBox.shrink()),
        );
      },
    );
  }
}

class _ScaledText extends TextScaler {
  const _ScaledText(this.system, this.factor);
  final TextScaler system;
  final double factor;
  @override
  double scale(double fontSize) => system.scale(fontSize * factor);
  @override
  double get textScaleFactor => scale(14) / 14;
}

class ReminderLifecycle extends ConsumerStatefulWidget {
  const ReminderLifecycle({required this.child, super.key});
  final Widget child;
  @override
  ConsumerState<ReminderLifecycle> createState() => _ReminderLifecycleState();
}

class _ReminderLifecycleState extends ConsumerState<ReminderLifecycle>
    with WidgetsBindingObserver {
  String? previousLocale;
  String? lastFocusPrompt;
  String? lastSosNotice;
  bool resyncing = false;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    prayerReminderOpen.addListener(_openNotification);
    _openNotification();
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    prayerReminderOpen.removeListener(_openNotification);
    super.dispose();
  }

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    final copy = Copy.of(context);
    if (previousLocale == copy.tag) return;
    previousLocale = copy.tag;
    unawaited(sync(copy));
    unawaited(publishPrayerWidget(ref.read(currentCity), copy));
    _publishFocus(copy);
    unawaited(
      readPendingFocus().then((payload) => _showFocus(payload, fromTap: true)),
    );
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.resumed && mounted) {
      final copy = Copy.of(context);
      unawaited(sync(copy));
      unawaited(publishPrayerWidget(ref.read(currentCity), copy));
      _publishFocus(copy);
      unawaited(
        readPendingFocus().then(
          (payload) => _showFocus(payload, fromTap: true),
        ),
      );
    }
  }

  Future<void> sync(Copy copy) async {
    if (resyncing) return;
    resyncing = true;
    try {
      final alerts = ref.read(prayerAlerts).toSet();
      final minutes = ref.read(reminderMinutes);
      final focus = ref.read(focusEnabled);
      if (alerts.isNotEmpty || focus) {
        await ref.read(citiesProvider.future);
        if (!mounted) return;
        await syncPrayerReminders(
          ref.read(currentCity),
          alerts,
          ref.read(audible),
          copy,
          focus: focus,
          pauseUntil: ref.read(focusPauseUntil),
          fullScreen: ref.read(focusFullScreen),
        );
      }
      if (minutes != null && mounted) {
        await syncDhikrReminder(minutes, ref.read(audible), copy);
      }
      if (mounted && ref.read(ramadanAlerts)) {
        ref.invalidate(ramadanSeasonProvider);
        final season = await ref.read(ramadanSeasonProvider.future);
        if (!mounted) return;
        await ref.read(citiesProvider.future);
        if (!mounted) return;
        await syncRamadanReminders(
          ref.read(currentCity),
          season,
          ref.read(audible),
          copy,
        );
      }
    } catch (_) {
      // An unavailable notification service should not prevent navigation or offline prayer times.
    } finally {
      resyncing = false;
    }
  }

  void _openNotification() {
    final payload = prayerReminderOpen.value;
    if (payload == null) return;
    prayerReminderOpen.value = null;
    _showFocus(payload, fromTap: true);
  }

  void _showFocus(String? payload, {bool fromTap = false}) {
    final parsed = parseFocusPayload(payload);
    if (parsed == null ||
        (!fromTap && payload == lastFocusPrompt) ||
        !mounted) {
      return;
    }
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!mounted ||
          (!fromTap && payload == lastFocusPrompt) ||
          !focusActiveAt(
            ref.read(focusEnabled),
            ref.read(focusPauseUntil),
            DateTime.now(),
          )) {
        return;
      }
      final date = DateTime.parse('${parsed.day}T00:00:00Z');
      if (WorshipLedger.decode(
        ref.read(worshipLog),
      ).completedOn(date).contains(parsed.prayer)) {
        return;
      }
      lastFocusPrompt = payload;
      final router = ref.read(routerProvider);
      final route = '/prayer-focus/${parsed.day}/${parsed.prayer}';
      if (router.routeInformationProvider.value.uri.path != route) {
        router.push(route);
      }
    });
    WidgetsBinding.instance.ensureVisualUpdate();
  }

  void _promptIfDue(DateTime? time) {
    final lifecycle = WidgetsBinding.instance.lifecycleState;
    if (lifecycle != null && lifecycle != AppLifecycleState.resumed) return;
    if (time == null ||
        !focusActiveAt(
          ref.read(focusEnabled),
          ref.read(focusPauseUntil),
          time,
        )) {
      return;
    }
    final router = ref.read(routerProvider);
    if (![
      '/',
      '/prayer',
    ].contains(router.routeInformationProvider.value.uri.path)) {
      return;
    }
    final date = tz.TZDateTime.from(time, uzbekistan);
    final city = ref.read(currentCity);
    final calendar = ref
        .read(calendarProvider((city: city.id, year: date.year)))
        .valueOrNull;
    final times = prayerSchedule(city, date, calendar);
    for (final prayer in prayerIds) {
      final elapsed = time.difference(times[prayer]!);
      if (!elapsed.isNegative && elapsed < const Duration(minutes: 1)) {
        _showFocus(focusPayload(date, prayer));
      }
    }
  }

  void _publishFocus(Copy copy) => unawaited(
    publishFocusSettings(
      ref.read(currentCity),
      copy,
      enabled: ref.read(focusEnabled),
      pauseUntil: ref.read(focusPauseUntil),
      selection: ref.read(focusBlockedPackages),
      ledger: WorshipLedger.decode(ref.read(worshipLog)),
    ),
  );

  @override
  Widget build(BuildContext context) {
    ref.listen(currentCity, (_, city) {
      unawaited(publishPrayerWidget(city, Copy.of(context)));
      _publishFocus(Copy.of(context));
    });
    ref.listen(tick, (_, value) => _promptIfDue(value.valueOrNull));
    ref.listen(focusEnabled, (_, _) => _publishFocus(Copy.of(context)));
    ref.listen(focusPauseUntil, (_, _) => _publishFocus(Copy.of(context)));
    ref.listen(focusBlockedPackages, (_, _) => _publishFocus(Copy.of(context)));
    ref.listen(worshipLog, (_, _) => _publishFocus(Copy.of(context)));
    if (sosPilotBuild &&
        ref.watch(signedIn) &&
        ref.watch(sosPilot).valueOrNull == true) {
      ref.listen(sosUpdates, (_, value) {
        final event = value.valueOrNull;
        if (event == null ||
            !event.incoming ||
            lastSosNotice == event.id ||
            WidgetsBinding.instance.lifecycleState !=
                AppLifecycleState.resumed) {
          return;
        }
        lastSosNotice = event.id;
        final copy = Copy.of(context);
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
            content: Text(copy['sosNewNotice']),
            action: SnackBarAction(
              label: copy['sosInbox'],
              onPressed: () {
                if (ref.read(signedIn)) ref.read(routerProvider).push('/sos');
              },
            ),
          ),
        );
      });
    }
    return widget.child;
  }
}

class MainShell extends StatelessWidget {
  const MainShell(this.path, this.child, {super.key});
  final String path;
  final Widget child;
  @override
  Widget build(BuildContext context) {
    final copy = Copy.of(context);
    final index = paths.indexOf(path).clamp(0, paths.length - 1).toInt();
    const icons = [
      Icons.home_outlined,
      Icons.schedule,
      Icons.volunteer_activism_outlined,
      Icons.spa_outlined,
      Icons.more_horiz,
    ];
    return Scaffold(
      appBar: AppBar(
        title: Text(index == 0 ? 'ehson.uz' : copy[navigation[index]]),
      ),
      body: SafeArea(top: false, bottom: false, child: child),
      bottomNavigationBar: NavigationBar(
        selectedIndex: index,
        onDestinationSelected: (value) => context.go(paths[value]),
        destinations: [
          for (var i = 0; i < icons.length; i++)
            NavigationDestination(
              icon: Icon(icons[i]),
              label: copy[navigation[i]],
            ),
        ],
      ),
    );
  }
}

class HomePage extends ConsumerWidget {
  const HomePage({super.key});
  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final copy = Copy.of(context);
    const filters = (category: '', region: '', urgent: true);
    final urgent = ref.watch(feedProvider(filters));
    return ListView(
      padding: const EdgeInsets.all(20),
      children: [
        const PrayerCard(),
        const SizedBox(height: 20),
        Text(copy['urgent'], style: Theme.of(context).textTheme.titleLarge),
        urgent.when(
          loading: () => const LinearProgressIndicator(),
          error: (_, _) => TextButton(
            onPressed: () => ref.invalidate(feedProvider(filters)),
            child: Text(copy['retry']),
          ),
          data: (items) => items.isEmpty
              ? Text(copy['empty'])
              : SizedBox(
                  height: 135,
                  child: ListView.separated(
                    scrollDirection: Axis.horizontal,
                    itemCount: items.length,
                    separatorBuilder: (_, _) => const SizedBox(width: 8),
                    itemBuilder: (_, index) =>
                        SizedBox(width: 245, child: CampaignTile(items[index])),
                  ),
                ),
        ),
        const SizedBox(height: 16),
        Wrap(
          spacing: 8,
          runSpacing: 8,
          children: [
            OutlinedButton.icon(
              onPressed: () => context.push('/zakat'),
              icon: const Icon(Icons.calculate_outlined),
              label: Text(copy['zakat']),
            ),
            OutlinedButton.icon(
              onPressed: () => context.push('/mosques'),
              icon: const Icon(Icons.map_outlined),
              label: Text(copy['mosques']),
            ),
            OutlinedButton.icon(
              onPressed: () => context.go('/dhikr'),
              icon: const Icon(Icons.spa_outlined),
              label: Text(copy['tasbih']),
            ),
            OutlinedButton.icon(
              onPressed: () => context.push('/xatm'),
              icon: const Icon(Icons.group_outlined),
              label: Text(copy['khatm']),
            ),
          ],
        ),
      ],
    );
  }
}
