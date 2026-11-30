import 'dart:io';

import 'package:dio/dio.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:hive_flutter/hive_flutter.dart';
import 'package:integration_test/integration_test.dart';
import 'package:mobile/app.dart';
import 'package:mobile/core/api.dart';
import 'package:mobile/core/store.dart';
import 'package:mobile/features/charity/charity.dart';
import 'package:mobile/features/prayer/prayer_config.dart';
import 'package:mobile/features/prayer/prayer_page.dart';
import 'package:mobile/features/zakat/zakat_page.dart';
import 'package:timezone/data/latest.dart' as tz;

void main() {
  IntegrationTestWidgetsFlutterBinding.ensureInitialized();

  testWidgets('renders App Store screens with synthetic campaigns', (
    tester,
  ) async {
    const port = int.fromEnvironment('STORE_CAPTURE_PORT');
    expect(port, greaterThan(0));
    tz.initializeTimeZones();
    final directory = await Directory.systemTemp.createTemp('ehson-store-');
    Hive.init(directory.path);
    final preferences = await Hive.openBox<dynamic>('settings');
    final publicCache = await Hive.openBox<dynamic>('public-cache');
    final api = Dio()
      ..interceptors.add(
        InterceptorsWrapper(
          onRequest: (options, handler) => handler.resolve(
            Response<void>(requestOptions: options, statusCode: 404),
          ),
        ),
      );
    final capture = HttpClient()
      ..connectionTimeout = const Duration(seconds: 15);
    addTearDown(() async {
      api.close();
      capture.close(force: true);
      await Hive.close();
      await directory.delete(recursive: true);
    });

    Future<void> screenshot(String locale, String screen) async {
      final request = await capture.postUrl(
        Uri.http('127.0.0.1:$port', '/$locale/$screen'),
      );
      final response = await request.close().timeout(
        const Duration(seconds: 30),
      );
      await response.drain<void>();
      expect(response.statusCode, HttpStatus.noContent);
    }

    final scope = ProviderContainer(
      overrides: [
        settings.overrideWithValue(preferences),
        apiProvider.overrideWithValue(Api(api, publicCache)),
        calendarProvider.overrideWith(
          (ref, query) async => const OfficialTimetable({}),
        ),
        tick.overrideWith((ref) => Stream.value(DateTime.utc(2026, 11, 30, 6))),
        feedProvider.overrideWith(
          (ref, filters) async => [
            {
              'id': 'store-preview-1',
              'title': 'Namuna ehson',
              'targetTiyin': '850000000',
              'collectedTiyin': '150000000',
            },
            {
              'id': 'store-preview-2',
              'title': 'Namuna yordam',
              'targetTiyin': '500000000',
              'collectedTiyin': '250000000',
            },
          ],
        ),
      ],
    );
    addTearDown(scope.dispose);
    await tester.pumpWidget(
      UncontrolledProviderScope(container: scope, child: const EhsonApp()),
    );
    await tester.runAsync(() => scope.read(citiesProvider.future));
    final router = scope.read(routerProvider);

    for (final locale in ['uz-Latn', 'ru']) {
      await tester.runAsync(() => scope.read(language.notifier).set(locale));
      for (final (route, type, name) in [
        ('/', HomePage, '01-home'),
        ('/prayer', PrayerPage, '02-prayer'),
        ('/charity', CharityPage, '03-charity'),
        ('/zakat', ZakatPage, '04-zakat'),
      ]) {
        router.go(route);
        await tester.pumpAndSettle();
        expect(find.byType(type), findsOneWidget);
        if (type == CharityPage) {
          final campaign = find.text('Namuna ehson');
          await tester.scrollUntilVisible(campaign, 260, maxScrolls: 12);
          await tester.pumpAndSettle();
          expect(campaign.hitTestable(), findsOneWidget);
        }
        await tester.runAsync(() => screenshot(locale, name));
      }
    }
  });
}
