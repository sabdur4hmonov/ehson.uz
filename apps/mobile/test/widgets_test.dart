import 'dart:convert';

import 'package:dio/dio.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_localizations/flutter_localizations.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:hive_flutter/hive_flutter.dart';
import 'package:mobile/app.dart';
import 'package:mobile/core/api.dart';
import 'package:mobile/core/i18n.dart';
import 'package:mobile/core/reminders.dart';
import 'package:mobile/core/store.dart';
import 'package:mobile/features/dhikr/dhikr.dart';
import 'package:mobile/features/prayer/prayer_config.dart';
import 'package:mobile/features/prayer/prayer_page.dart';
import 'package:mobile/features/settings/settings_page.dart';
import 'package:mobile/features/sos/sos_data.dart';
import 'package:mobile/features/sos/sos_page.dart';
import 'package:timezone/data/latest.dart' as tz;

class _FixtureCopy extends LocalizationsDelegate<Copy> {
  const _FixtureCopy(this.copy);

  final Copy copy;

  @override
  bool isSupported(Locale locale) => locale.languageCode == 'uz';

  @override
  Future<Copy> load(Locale locale) => SynchronousFuture(copy);

  @override
  bool shouldReload(_FixtureCopy old) => old.copy != copy;
}

class _FixtureBox implements Box<dynamic> {
  final _values = <dynamic, dynamic>{};

  @override
  dynamic get(dynamic key, {dynamic defaultValue}) =>
      _values.containsKey(key) ? _values[key] : defaultValue;

  @override
  Future<void> put(dynamic key, dynamic value) async {
    _values[key] = value;
  }

  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  late _FixtureBox fixture;
  late Copy copy;
  late List<City> cities;

  setUpAll(tz.initializeTimeZones);

  setUp(() async {
    final labels = await rootBundle.loadString('lib/l10n/uz-Latn.arb');
    copy = Copy(jsonDecode(labels) as Map<String, dynamic>, 'uz-Latn');
    cities = parseCities(await rootBundle.loadString('assets/cities.json'));
    fixture = _FixtureBox();
  });

  Widget view(Widget widget, {Api? api, SosWorkspace? sos}) => ProviderScope(
    overrides: [
      settings.overrideWithValue(fixture),
      if (api != null) apiProvider.overrideWithValue(api),
      if (sos != null) ...[
        signedIn.overrideWith((ref) => true),
        sosPilot.overrideWith((ref) async => true),
        sosWorkspace.overrideWith((ref) async => sos),
        sosUpdates.overrideWith((ref) => const Stream.empty()),
      ],
    ],
    child: MaterialApp(
      localizationsDelegates: [
        _FixtureCopy(copy),
        ...GlobalMaterialLocalizations.delegates,
      ],
      locale: latin,
      supportedLocales: const [latin],
      home: Scaffold(body: widget),
    ),
  );

  Future<void> launch(
    WidgetTester tester, {
    required void Function(RequestOptions, RequestInterceptorHandler) request,
  }) async {
    tester.view.devicePixelRatio = 1;
    tester.view.physicalSize = const Size(800, 1200);
    addTearDown(tester.view.resetDevicePixelRatio);
    addTearDown(tester.view.resetPhysicalSize);
    final dio = Dio()
      ..interceptors.add(InterceptorsWrapper(onRequest: request));
    addTearDown(dio.close);
    await tester.pumpWidget(
      ProviderScope(
        overrides: [
          settings.overrideWithValue(fixture),
          apiProvider.overrideWithValue(Api(dio, fixture)),
          citiesProvider.overrideWith((ref) async => cities),
          tick.overrideWith(
            (ref) => Stream.value(DateTime.utc(2026, 11, 29, 6)),
          ),
          calendarProvider.overrideWith(
            (ref, arg) async => const OfficialTimetable({}),
          ),
        ],
        child: EhsonApp(copyDelegate: _FixtureCopy(copy)),
      ),
    );
    await tester.pumpAndSettle();
  }

  List<Json> feed = [
    {
      'id': 'sample',
      'title': 'Sample campaign',
      'targetTiyin': '600000',
      'collectedTiyin': '150000',
    },
  ];

  void resolveFeed(RequestOptions request, RequestInterceptorHandler handler) {
    expect(request.path, '/campaigns');
    handler.resolve(Response(requestOptions: request, data: feed));
  }

  testWidgets('home loads urgent campaigns and shows the next prayer', (
    tester,
  ) async {
    await launch(
      tester,
      request: (request, handler) {
        expect(request.queryParameters, {'urgent': true});
        resolveFeed(request, handler);
      },
    );
    expect(find.text('ehson.uz'), findsOneWidget);
    expect(find.text('${copy['next']} · Toshkent'), findsOneWidget);
    expect(find.text('Sample campaign'), findsOneWidget);
  });

  testWidgets('home opens the public Khatm groups', (tester) async {
    await launch(
      tester,
      request: (request, handler) {
        if (request.path == '/campaigns') {
          resolveFeed(request, handler);
          return;
        }
        expect(request.path, '/khatms');
        handler.resolve(
          Response(
            requestOptions: request,
            data: [
              {
                'id': 'fixture',
                'title': 'Fixture Khatm',
                'intention': 'Fixture intention',
              },
            ],
          ),
        );
      },
    );
    await tester.tap(find.widgetWithText(OutlinedButton, copy['khatm']));
    await tester.pumpAndSettle();
    expect(find.text('Fixture Khatm'), findsOneWidget);
  });

  testWidgets('prayer tab finds a city and displays sunrise offline', (
    tester,
  ) async {
    await launch(tester, request: resolveFeed);
    await tester.tap(
      find.widgetWithText(NavigationDestination, copy['prayer']),
    );
    await tester.pumpAndSettle();
    expect(find.text(copy['sunrise']), findsOneWidget);
    await tester.tap(find.text('${copy['city']} · Toshkent'));
    await tester.pumpAndSettle();
    await tester.enterText(find.byType(TextField), 'Самарканд');
    await tester.pumpAndSettle();
    await tester.tap(find.text('Samarqand'));
    await tester.pumpAndSettle();
    expect(find.text('${copy['next']} · Samarqand'), findsOneWidget);
    expect(fixture.get('city'), 'Samarkand');
  });

  testWidgets(
    'Qazo counts update in device storage without a network request',
    (tester) async {
      await launch(tester, request: resolveFeed);
      await tester.tap(
        find.widgetWithText(NavigationDestination, copy['prayer']),
      );
      await tester.pumpAndSettle();
      final entry = find.text(copy['qazo']);
      await tester.ensureVisible(entry);
      await tester.tap(entry);
      await tester.pumpAndSettle();
      await tester.tap(find.byTooltip("${copy['fajr']} · ${copy['qazoAdd']}"));
      await tester.pumpAndSettle();
      expect((fixture.get('worship-ledger') as Map)['missed'], {'fajr': 1});
    },
  );

  testWidgets('charity tab sends applied region and urgency filters', (
    tester,
  ) async {
    final queries = <Json>[];
    await launch(
      tester,
      request: (request, handler) {
        queries.add(Map.of(request.queryParameters));
        resolveFeed(request, handler);
      },
    );
    await tester.tap(
      find.widgetWithText(NavigationDestination, copy['charity']),
    );
    await tester.pumpAndSettle();
    expect(find.text('Sample campaign'), findsOneWidget);
    await tester.enterText(find.byType(TextField), 'Samarqand');
    FocusManager.instance.primaryFocus?.unfocus();
    await tester.tap(find.byType(SwitchListTile));
    await tester.pumpAndSettle();
    await tester.tap(find.text(copy['apply']));
    await tester.pumpAndSettle();
    expect(queries.last, {'region': 'Samarqand', 'urgent': true});
  });

  testWidgets('charity opens the public sponsorship directory', (tester) async {
    await launch(
      tester,
      request: (request, handler) {
        if (request.path == '/campaigns') {
          resolveFeed(request, handler);
          return;
        }
        expect(request.path, '/orphans');
        expect(request.headers['Authorization'], isNull);
        handler.resolve(
          Response(
            requestOptions: request,
            data: [
              {
                'id': 'fixture',
                'firstName': 'Fixture',
                'ageRange': 'AGE_6_12',
                'region': 'TOSHKENT',
                'needs': ['FOOD'],
              },
            ],
          ),
        );
      },
    );
    await tester.tap(
      find.widgetWithText(NavigationDestination, copy['charity']),
    );
    await tester.pumpAndSettle();
    await tester.tap(find.text(copy['sponsorship']));
    await tester.pumpAndSettle();
    expect(find.text('Fixture'), findsOneWidget);
    expect(find.textContaining(copy['sponsorRegion_TOSHKENT']), findsOneWidget);
    expect(fixture.get('/orphans'), isNull);
  });

  testWidgets('more opens the public Hashar schedule', (tester) async {
    final starts = DateTime.now().toUtc().add(const Duration(days: 1));
    await launch(
      tester,
      request: (request, handler) {
        if (request.path == '/campaigns') {
          resolveFeed(request, handler);
          return;
        }
        expect(request.path, '/hashar');
        handler.resolve(
          Response(
            requestOptions: request,
            data: [
              {
                'id': 'hashar-fixture',
                'title': 'Fixture Hashar',
                'description': 'Fixture event description',
                'locationName': 'Fixture place',
                'organizerName': 'Fixture organizer',
                'startsAt': starts.toIso8601String(),
                'endsAt': starts
                    .add(const Duration(hours: 1))
                    .toIso8601String(),
                'latitude': 41.3,
                'longitude': 69.2,
                'slots': 10,
                'requiredSkills': ['EVENT_SUPPORT'],
                '_count': {'attendance': 2},
              },
            ],
          ),
        );
      },
    );
    await tester.tap(find.widgetWithText(NavigationDestination, copy['more']));
    await tester.pumpAndSettle();
    await tester.tap(find.text(copy['hashar']));
    await tester.pumpAndSettle();
    expect(find.text('Fixture Hashar'), findsOneWidget);
    expect(find.text('${copy['hasharAvailable']} · 8'), findsOneWidget);
    expect(find.text(copy['hasharMap']), findsOneWidget);
  });

  testWidgets('SOS stays closed in the default build', (tester) async {
    await tester.pumpWidget(view(const SosPage()));
    await tester.pumpAndSettle();
    expect(find.text(copy['sosUnavailable']), findsOneWidget);
    expect(find.text('103'), findsNothing);
  });

  testWidgets('SOS keeps medical sending disabled before opening the dialer', (
    tester,
  ) async {
    await tester.pumpWidget(
      view(
        const SosPage(),
        sos: (
          active: null,
          inbox: [],
          contacts: [
            for (final id in ['a', 'b', 'c']) {'contactId': id, 'alias': id},
          ],
          trustedBy: [],
          canVolunteer: false,
          availableUntil: null,
        ),
      ),
    );
    await tester.pumpAndSettle();
    expect(find.text('103'), findsOneWidget);
    final send = find.widgetWithText(FilledButton, copy['sosSend']);
    expect(tester.widget<FilledButton>(send).onPressed, isNull);
    await tester.tap(find.byType(DropdownButton<String>));
    await tester.pumpAndSettle();
    await tester.tap(find.text(copy['sosDANGER']).last);
    await tester.pumpAndSettle();
    expect(find.text(copy['sosDangerOnly']), findsOneWidget);
    expect(find.text(copy['sosWomenOnly']), findsNothing);
    expect(tester.widget<FilledButton>(send).onPressed, isNotNull);
  });

  testWidgets('a tapped focus reminder records a private manual confirmation', (
    tester,
  ) async {
    await fixture.put('prayer-focus-enabled', true);
    await launch(tester, request: resolveFeed);
    prayerReminderOpen.value = 'prayer-focus:2026-11-29:isha';
    await tester.pumpAndSettle();
    await tester.tap(find.text(copy['focusDone']));
    await tester.pumpAndSettle();
    final history = (fixture.get('worship-ledger') as Map)['daily'] as Map;
    expect(history['2026-11-29'], ['isha']);
  });

  testWidgets('tasbih increments and resets', (tester) async {
    await tester.pumpWidget(view(const Tasbih()));
    await tester.pumpAndSettle();
    await tester.tap(find.byType(FilledButton));
    await tester.pump();
    expect(find.text('1'), findsOneWidget);
    await tester.tap(find.byType(OutlinedButton));
    await tester.pump();
    expect(find.text('0'), findsOneWidget);
  });

  testWidgets('zakat falls back to disclosed sample prices if offline', (
    tester,
  ) async {
    await launch(
      tester,
      request: (options, handler) {
        if (options.path == '/campaigns') {
          resolveFeed(options, handler);
          return;
        }
        expect(options.path, '/zakat/calculate');
        handler.reject(
          DioException(
            requestOptions: options,
            type: DioExceptionType.connectionError,
          ),
        );
      },
    );
    await tester.tap(find.widgetWithText(OutlinedButton, copy['zakat']));
    await tester.pumpAndSettle();
    await tester.enterText(find.byType(TextField).first, '10000000');
    FocusManager.instance.primaryFocus?.unfocus();
    await tester.pumpAndSettle();
    await tester.tap(find.byType(FilledButton));
    await tester.pumpAndSettle();
    expect(find.text(copy['offline']), findsOneWidget);
    expect(find.text(copy['mockPrices']), findsOneWidget);
    expect(find.text('250 000 so‘m'), findsOneWidget);
  });
}
