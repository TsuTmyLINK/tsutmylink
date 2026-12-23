import 'dart:async';
import 'dart:io';

import 'package:flutter_local_notifications/flutter_local_notifications.dart';
import 'package:timezone/timezone.dart' as tz;

import 'reminders.dart';

/// Thông báo nhắc việc qua `flutter_local_notifications`.
///
/// - Windows: toast hẹn giờ do hệ điều hành giữ - hiện cả khi app đã đóng, còn sau khi khởi động lại máy.
/// - Android: AlarmManager KHÔNG chính xác (`inexactAllowWhileIdle`, có thể trễ vài phút - đủ cho nhắc theo ngày);
///   không xin `SCHEDULE_EXACT_ALARM`/`USE_EXACT_ALARM` (chính sách Play chỉ cho app báo thức/lịch). Sau khởi động lại
///   máy, `ScheduledNotificationBootReceiver` của plugin lập lại lịch.
/// - Lịch tính bằng UTC từ giờ địa phương lúc lập: không cần cơ sở dữ liệu múi giờ; app lập lại mỗi lần mở / quay lại
///   tiền cảnh nên đổi múi giờ cũng chỉ lệch tới lần mở kế.
final class LocalReminderNotifier implements ReminderNotifier {
  LocalReminderNotifier();

  final _plugin = FlutterLocalNotificationsPlugin();
  // Không phát rộng: bấm thông báo mở app từ trạng thái đóng xảy ra TRƯỚC khi bộ lập lịch lắng nghe - giữ lại tới lúc đó.
  final _taps = StreamController<String>();
  Future<void>? _init;

  static const _channelId = 'reminders';
  static const _monitorChannelId = 'monitor';
  static const _nudgeChannelId = 'unit_nudges';

  @override
  bool get supported => Platform.isWindows || Platform.isAndroid;

  @override
  Stream<String> get taps => _taps.stream;

  Future<void> _ready() => _init ??= _initialize();

  Future<void> _initialize() async {
    await _plugin.initialize(
      settings: const InitializationSettings(
        android: AndroidInitializationSettings('@mipmap/ic_launcher'),
        windows: WindowsInitializationSettings(
          appName: 'Tsu Tmy LINK',
          // Cố định từ P5 - đổi sẽ mồ côi lịch toast cũ và mục thông báo trong Cài đặt Windows.
          appUserModelId: 'TsuMIND.TmyLINK',
          guid: '5e04bdfd-a767-49c3-8f53-9c208485980d',
        ),
      ),
      onDidReceiveNotificationResponse: (r) {
        if (r.payload case final p?) _taps.add(p);
      },
    );
    final launch = await _plugin.getNotificationAppLaunchDetails();
    if (launch?.didNotificationLaunchApp ?? false) {
      if (launch!.notificationResponse?.payload case final p?) _taps.add(p);
    }
  }

  AndroidFlutterLocalNotificationsPlugin? get _android =>
      _plugin.resolvePlatformSpecificImplementation<AndroidFlutterLocalNotificationsPlugin>();

  @override
  Future<bool> permitted() async {
    if (!supported) return false;
    await _ready();
    if (Platform.isAndroid) return await _android?.areNotificationsEnabled() ?? false;
    // Windows: người dùng tắt thông báo trong Cài đặt hệ thống thì toast bị nuốt im lặng - không có API hỏi trước.
    return true;
  }

  @override
  Future<bool> requestPermission() async {
    if (!supported) return false;
    await _ready();
    if (Platform.isAndroid) return await _android?.requestNotificationsPermission() ?? false;
    return true;
  }

  @override
  Future<void> show(
    int id,
    String title,
    String body, {
    required String payload,
    NoticeChannel channel = NoticeChannel.monitor,
  }) async {
    if (!supported) return;
    await _ready();
    final (channelId, category, importance) = switch (channel) {
      NoticeChannel.monitor => (_monitorChannelId, AndroidNotificationCategory.status, Importance.defaultImportance),
      NoticeChannel.reminders => (_channelId, AndroidNotificationCategory.reminder, Importance.defaultImportance),
      // Đôn đốc cần người nhận thấy ngay (nghiệm thu TT5: < 10 giây) ⇒ hiện nổi trên màn hình đang mở khoá.
      NoticeChannel.nudges => (_nudgeChannelId, AndroidNotificationCategory.message, Importance.high),
    };
    await _plugin.show(
      id: id,
      title: title,
      body: body,
      payload: payload,
      notificationDetails: NotificationDetails(
        android: AndroidNotificationDetails(
          channelId,
          title,
          importance: importance,
          priority: importance == Importance.high ? Priority.high : Priority.defaultPriority,
          // Nhắc máy chủ THAY ô cục bộ cùng ngày (cùng mã, unit_alerts.dart): còn đang hiện thì cập nhật lặng lẽ, không kêu lại.
          onlyAlertOnce: channel == NoticeChannel.reminders,
          // Màn khoá chỉ hiện "có thông báo" (THREAT_MODEL T20, T58); nội dung vốn chỉ là số đếm.
          visibility: NotificationVisibility.private,
          category: category,
        ),
        windows: const WindowsNotificationDetails(),
      ),
    );
  }

  @override
  Future<void> replace(Iterable<int> slots, List<ReminderNotice> notices) async {
    if (!supported) return;
    await _ready();
    for (final id in slots) {
      await _plugin.cancel(id: id);
    }
    for (final n in notices) {
      await _plugin.zonedSchedule(
        id: n.id,
        title: n.title,
        body: n.body,
        scheduledDate: tz.TZDateTime.from(n.at.toUtc(), tz.UTC),
        payload: n.payload,
        androidScheduleMode: AndroidScheduleMode.inexactAllowWhileIdle,
        notificationDetails: NotificationDetails(
          android: AndroidNotificationDetails(
            _channelId,
            n.title,
            // Nội dung chỉ có số đếm, nhưng vẫn ẩn trên màn khoá theo mặc định an toàn của Android.
            visibility: NotificationVisibility.private,
            category: AndroidNotificationCategory.reminder,
          ),
          windows: const WindowsNotificationDetails(),
        ),
      );
    }
  }
}
