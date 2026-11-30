import 'package:flutter_local_notifications/flutter_local_notifications.dart';
import 'package:flutter/foundation.dart';
import 'package:timezone/timezone.dart' as tz;

import '../features/prayer/prayer_config.dart';
import '../features/prayer_focus/focus_settings.dart';
import '../features/ramadan/ramadan_calendar.dart';
import 'i18n.dart';

final notifications = FlutterLocalNotificationsPlugin();
final prayerReminderOpen = ValueNotifier<String?>(null);

Future<void> initReminders() async {
  await notifications.initialize(
    const InitializationSettings(
      android: AndroidInitializationSettings('@mipmap/ic_launcher'),
      iOS: DarwinInitializationSettings(
        requestAlertPermission: false,
        requestBadgePermission: false,
        requestSoundPermission: false,
      ),
    ),
    onDidReceiveNotificationResponse: (response) =>
        prayerReminderOpen.value = response.payload,
  );
  final launch = await notifications.getNotificationAppLaunchDetails();
  if (launch?.didNotificationLaunchApp == true) {
    prayerReminderOpen.value = launch?.notificationResponse?.payload;
  }
}

Future<bool> reminderPermission() async {
  final android = notifications
      .resolvePlatformSpecificImplementation<
        AndroidFlutterLocalNotificationsPlugin
      >();
  if (android != null) {
    return await android.requestNotificationsPermission() ?? true;
  }
  final apple = notifications
      .resolvePlatformSpecificImplementation<
        IOSFlutterLocalNotificationsPlugin
      >();
  return await apple?.requestPermissions(alert: true, sound: true) ?? false;
}

Future<bool> fullScreenReminderPermission() async {
  if (!kDebugMode || defaultTargetPlatform != TargetPlatform.android) {
    return false;
  }
  final android = notifications
      .resolvePlatformSpecificImplementation<
        AndroidFlutterLocalNotificationsPlugin
      >();
  return await android?.requestFullScreenIntentPermission() ?? false;
}

NotificationDetails _details(
  Copy copy,
  bool sound, {
  bool fullScreen = false,
}) => NotificationDetails(
  android: AndroidNotificationDetails(
    sound ? 'reminders-sound' : 'reminders-silent',
    sound ? copy['deviceSound'] : copy['silent'],
    playSound: sound,
    importance: Importance.high,
    fullScreenIntent: fullScreen,
  ),
  iOS: DarwinNotificationDetails(presentSound: sound),
);

Future<void> syncPrayerReminders(
  City city,
  Set<String> enabled,
  bool sound,
  Copy copy, {
  bool focus = false,
  int pauseUntil = 0,
  bool fullScreen = false,
}) async {
  final now = tz.TZDateTime.now(uzbekistan);
  final calendar = enabled.isEmpty && !focus
      ? null
      : await loadTimetable(city.id, now.year);
  final pending = await notifications.pendingNotificationRequests();
  for (final item in pending.where((item) => item.id >= 100 && item.id < 150)) {
    await notifications.cancel(item.id);
  }
  for (var day = 0; day < 10; day++) {
    final date = tz.TZDateTime(uzbekistan, now.year, now.month, now.day + day);
    final times = prayerSchedule(city, date, calendar);
    for (final entry in times.entries) {
      if (!prayerIds.contains(entry.key) || !entry.value.isAfter(now)) continue;
      final focused = focusActiveAt(focus, pauseUntil, entry.value);
      if (!enabled.contains(entry.key) && !focused) continue;
      await notifications.zonedSchedule(
        100 + day * 5 + prayerIds.indexOf(entry.key),
        copy[entry.key],
        copy[focused ? 'focusPrompt' : 'prayer'],
        entry.value,
        _details(
          copy,
          sound,
          fullScreen:
              focused &&
              fullScreen &&
              kDebugMode &&
              defaultTargetPlatform == TargetPlatform.android,
        ),
        androidScheduleMode: AndroidScheduleMode.inexactAllowWhileIdle,
        payload: focused ? focusPayload(date, entry.key) : null,
      );
    }
  }
}

Future<void> syncDhikrReminder(int? minutes, bool sound, Copy copy) async {
  if (minutes == null) {
    await notifications.cancel(200);
    return;
  }
  final now = tz.TZDateTime.now(uzbekistan);
  final hour = minutes ~/ 60;
  final minute = minutes % 60;
  var next = tz.TZDateTime(
    uzbekistan,
    now.year,
    now.month,
    now.day,
    hour,
    minute,
  );
  if (!next.isAfter(now)) {
    next = tz.TZDateTime(
      uzbekistan,
      now.year,
      now.month,
      now.day + 1,
      hour,
      minute,
    );
  }
  await notifications.zonedSchedule(
    200,
    copy['reminder'],
    copy['dhikr'],
    next,
    _details(copy, sound),
    androidScheduleMode: AndroidScheduleMode.inexactAllowWhileIdle,
    matchDateTimeComponents: DateTimeComponents.time,
  );
}

Future<void> syncRamadanReminders(
  City city,
  RamadanSeason? season,
  bool sound,
  Copy copy,
) async {
  final now = tz.TZDateTime.now(uzbekistan);
  for (final item in await notifications.pendingNotificationRequests()) {
    if (item.id >= 300 && item.id < 312) await notifications.cancel(item.id);
  }
  if (season == null) return;

  final calendars = <int, OfficialTimetable>{};
  for (var offset = 0; offset < 6; offset++) {
    final date = tz.TZDateTime(
      uzbekistan,
      now.year,
      now.month,
      now.day + offset,
    );
    if (!season.contains(season.fastingDay(date) + 1)) continue;
    final calendar = calendars[date.year] ??= await loadTimetable(
      city.id,
      date.year,
    );
    final times = prayerSchedule(city, date, calendar);
    final slots = [
      (300 + offset * 2, 'ramadanTaroveh', times['isha']!),
      if (season.isEveningInLastTen(date))
        (301 + offset * 2, 'ramadanLastNights', times['maghrib']!),
    ];
    for (final (id, title, at) in slots) {
      if (!at.isAfter(now)) continue;
      await notifications.zonedSchedule(
        id,
        copy[title],
        copy['ramadan'],
        at,
        _details(copy, sound),
        androidScheduleMode: AndroidScheduleMode.inexactAllowWhileIdle,
      );
    }
  }
}
