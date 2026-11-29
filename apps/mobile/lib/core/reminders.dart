import 'package:flutter_local_notifications/flutter_local_notifications.dart';
import 'package:timezone/timezone.dart' as tz;

import '../features/prayer/prayer_config.dart';
import 'i18n.dart';

final notifications = FlutterLocalNotificationsPlugin();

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
  );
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

NotificationDetails _details(Copy copy, bool sound) => NotificationDetails(
  android: AndroidNotificationDetails(
    sound ? 'reminders-sound' : 'reminders-silent',
    sound ? copy['deviceSound'] : copy['silent'],
    playSound: sound,
    importance: Importance.high,
  ),
  iOS: DarwinNotificationDetails(presentSound: sound),
);

Future<void> syncPrayerReminders(
  City city,
  Set<String> enabled,
  bool sound,
  Copy copy,
) async {
  final now = tz.TZDateTime.now(uzbekistan);
  final calendar = enabled.isEmpty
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
      if (!enabled.contains(entry.key) || !entry.value.isAfter(now)) continue;
      await notifications.zonedSchedule(
        100 + day * 5 + prayerIds.indexOf(entry.key),
        copy[entry.key],
        copy['prayer'],
        entry.value,
        _details(copy, sound),
        androidScheduleMode: AndroidScheduleMode.inexactAllowWhileIdle,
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
