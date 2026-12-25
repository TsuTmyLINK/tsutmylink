import 'dart:async';

// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter_localizations/flutter_localizations.dart';

import '../l10n/app_localizations.dart';
import 'app_scope.dart';
import 'bootstrap/platform.dart';
import 'data/directory_repository.dart';
import 'data/document_repository.dart';
import 'features/external/open_external.dart';
import 'features/lock/lock_screen.dart';
import 'features/shell/home_shell.dart';
import 'features/update/unofficial_gate.dart';
import 'features/update/update_lock.dart';
import 'services/app_lock.dart';
import 'services/monitor_service.dart';
import 'services/reminders.dart';
import 'services/settings_store.dart';
import 'services/system_directory.dart';
import 'services/unsaved_work.dart';
import 'services/update_gate.dart';
import 'ui/theme/app_theme.dart';
import 'ui/widgets/feedback.dart';

/// Gốc app: giao diện theo cài đặt, chỉ tiếng Việt, mở kho, khoá app.
class TmyApp extends StatefulWidget {
  const TmyApp({super.key, required this.platform, required this.settings, this.lock});
  final PlatformBindings platform;
  final SettingsStore settings;

  /// Cho test truyền bộ khoá có đồng hồ giả.
  final AppLockController? lock;

  @override
  State<TmyApp> createState() => _TmyAppState();
}

class _TmyAppState extends State<TmyApp> {
  AppLockController? _lock;
  ReminderScheduler? _reminders;
  MonitorScheduler? _monitor;
  final _changes = DirectoryChanges();
  final _documentChanges = DirectoryChanges();

  /// Cổng phiên bản (P8): kiểm từ lúc mở app, độc lập với kho - kho hỏng vẫn khoá khi có bản mới.
  late final UpdateGateController _updates;

  /// Danh bạ hệ thống (QT4): như cổng phiên bản, kiểm độc lập với kho (dữ liệu công khai có chữ ký, đọc được khi kho khoá).
  late final SystemDirectoryController _systemDirectory;

  /// Kho đang mở để ghép Danh bạ hệ thống; `null` ⇒ kho chưa mở được.
  DirectoryRepository? _repository;
  Future<void> _applying = Future.value();
  final _unsaved = UnsavedWork();
  Future<void> _drafts = Future.value();
  late Future<(DirectoryOpenResult, AppLockController)> _open = _start(widget.platform.openDirectory);

  /// Máy không bật PIN thì không bao giờ khoá ⇒ thêm lượt dọn bản tạm cũ mỗi khi app quay lại trước (ADR-0016).
  late final _lifecycle = AppLifecycleListener(
    onResume: () => unawaited(widget.platform.attachmentFiles.purge(olderThan: const Duration(minutes: 30))),
  );

  /// Mở kho + đọc trạng thái khoá app (bộ kiểm PIN trong kho bí mật) song song.
  Future<(DirectoryOpenResult, AppLockController)> _start(Future<DirectoryOpenResult> Function() action) async {
    final result = action();
    final lock =
        _lock ??
        widget.lock ??
        (AppLockController(
          settings: widget.settings,
          storage: widget.platform.storage,
          crypto: widget.platform.pin,
          biometric: widget.platform.biometric,
          enabled: await AppLockController.readEnabled(widget.platform.storage),
        )..attach());
    if (_lock == null) {
      lock.setWindowVisible(widget.platform.tray.windowVisible.value);
      _lifecycle;
      // Bản tạm giải mã của tệp đính kèm (ADR-0016): dọn khi mở app và mỗi lần app khoá.
      unawaited(widget.platform.attachmentFiles.purge());
      lock.addListener(() {
        if (lock.locked) unawaited(widget.platform.attachmentFiles.purge());
      });
    }
    _lock = lock;
    final opened = await result;
    if (opened is DirectoryReady) {
      _startReminders(opened.documents);
      _startMonitor(opened.repository);
      _repository = opened.repository;
      _applySystemDirectory();
    }
    return (opened, lock);
  }

  /// Ghép Danh bạ hệ thống vào kho (QT4 mục 3) khi mở kho và mỗi khi có bản mới. Nối tiếp, chạy nền: không chặn mở app.
  void _applySystemDirectory() {
    _applying = _applying.then((_) async {
      final repository = _repository;
      if (!mounted || repository == null) return;
      try {
        final changed = await repository.applySystemDirectory();
        if (changed && mounted) _changes.bump();
      } on Object {
        // Danh bạ trong kho giữ như trước; lần mở app hoặc bản mới kế tiếp ghép lại.
      }
    });
  }

  /// Lịch nhắc việc gắn với kho vừa mở (mở lại / tạo kho mới ⇒ thay bộ lập lịch).
  void _startReminders(DocumentRepository documents) {
    _reminders?.dispose();
    _reminders = ReminderScheduler(
      documents: documents,
      settings: widget.settings,
      notifier: widget.platform.notifier,
      changes: _documentChanges,
      now: widget.platform.now,
      onTap: () => unawaited(widget.platform.tray.show()),
    )..attach();
  }

  /// Lịch giám sát truy cập gắn với kho vừa mở.
  void _startMonitor(DirectoryRepository repository) {
    _monitor?.dispose();
    _monitor = MonitorScheduler(
      repository: repository,
      settings: widget.settings,
      notifier: widget.platform.notifier,
      background: widget.platform.monitorBackground,
      changes: _changes,
    );
    unawaited(_monitor!.attach());
  }

  void _reopen(Future<DirectoryOpenResult> Function() action) {
    final next = _start(action);
    setState(() {
      _open = next;
    });
    _wakeWhenOpened();
  }

  void _onTrayWindow() {
    final visible = widget.platform.tray.windowVisible.value;
    _lock?.setWindowVisible(visible);
    _wakeFrame();
    // App ẩn có thể bị thoát mà người dùng không thấy biểu mẫu dở (menu khay, bộ cài, tắt máy) ⇒ ghi nháp như lúc tự cập nhật; mở
    // lại cửa sổ thì biểu mẫu vẫn còn, bỏ nháp.
    _drafts = _drafts.then((_) => visible ? _unsaved.discardSaved() : _unsaved.saveAll()).onError((_, _) {});
  }

  /// Khi vòng đời là `hidden`, Flutter không vẽ khung ⇒ `HomeShell` (nơi mở đồng bộ chế độ Đơn vị) không được dựng lúc app khởi động
  /// ẩn ở khay. Engine Windows có báo `hidden` cho cửa sổ ẩn hay không tuỳ trạng thái cửa sổ con ⇒ không dựa vào đó: xin một khung khi
  /// kho mở xong nếu khung đang tắt.
  void _wakeWhenOpened() => unawaited(_open.then((_) => _wakeFrame(), onError: (Object _) => _wakeFrame()));

  void _wakeFrame() {
    final binding = WidgetsBinding.instance;
    if (mounted && !binding.framesEnabled) binding.scheduleForcedFrame();
  }

  @override
  void initState() {
    super.initState();
    // Trước MaterialApp: Quay lại khi modal cập nhật/không chính thức đang hiện không pop trang nằm dưới modal.
    installModalBackDispatcher();
    widget.platform.tray.windowVisible.addListener(_onTrayWindow);
    _wakeWhenOpened();
    _updates = UpdateGateController(widget.platform.updates, now: widget.platform.now)..attach();
    _systemDirectory =
        SystemDirectoryController(
            widget.platform.systemDirectory,
            now: widget.platform.now,
            lastVerified: widget.settings.directoryLastVerified,
            onVerified: (at) => unawaited(widget.settings.setDirectoryLastVerified(at)),
          )
          ..addListener(_applySystemDirectory)
          ..attach();
  }

  @override
  void dispose() {
    widget.platform.tray.windowVisible.removeListener(_onTrayWindow);
    _lifecycle.dispose();
    _updates.dispose();
    _systemDirectory.dispose();
    if (widget.lock == null) _lock?.dispose();
    _reminders?.dispose();
    _monitor?.dispose();
    _changes.dispose();
    _documentChanges.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return ListenableBuilder(
      listenable: widget.settings,
      builder: (context, _) => MaterialApp(
        onGenerateTitle: (c) => AppLocalizations.of(c).appTitle,
        debugShowCheckedModeBanner: false,
        theme: buildTheme(Brightness.light),
        darkTheme: buildTheme(Brightness.dark),
        themeMode: widget.settings.theme.mode,
        locale: SettingsStore.appLocale,
        supportedLocales: SettingsStore.supportedLocales,
        localizationsDelegates: const [
          AppLocalizations.delegate,
          // ignore: deprecated_member_use
          GlobalMaterialLocalizations.delegate,
          GlobalWidgetsLocalizations.delegate,
          // ignore: deprecated_member_use
          GlobalCupertinoLocalizations.delegate,
        ],
        // Chỉ tiếng Việt (ADR-0021): hệ điều hành đặt ngôn ngữ nào cũng ra vi.
        localeResolutionCallback: (_, _) => SettingsStore.appLocale,
        // AppScope + màn khoá đặt TRÊN Navigator gốc: hộp thoại (nhập gói, bảng lệnh) cũng thấy AppScope, và màn khoá
        // che được cả chúng.
        builder: (context, navigator) => FutureBuilder<(DirectoryOpenResult, AppLockController)>(
          future: _open,
          builder: (context, snap) => switch (snap.data) {
            (DirectoryReady(:final repository, :final documents, :final sync, :final backup), final lock) => AppScope(
              platform: widget.platform,
              settings: widget.settings,
              lock: lock,
              repository: repository,
              documents: documents,
              changes: _changes,
              documentChanges: _documentChanges,
              reminders: _reminders!,
              monitor: _monitor!,
              sync: sync,
              backup: backup,
              updates: _updates,
              systemDirectory: _systemDirectory,
              unsaved: _unsaved,
              // Màn khoá app TRÊN modal cập nhật: chưa mở khoá PIN thì không xuất được dữ liệu.
              child: _LockGate(
                lock: lock,
                child: UnofficialGate(
                  platform: widget.platform,
                  backup: backup,
                  child: UpdateGateLayer(
                    controller: _updates,
                    platform: widget.platform,
                    backup: backup,
                    unsaved: _unsaved,
                    child: navigator!,
                  ),
                ),
              ),
            ),
            _ => UnofficialGate(
              platform: widget.platform,
              backup: null,
              child: UpdateGateLayer(controller: _updates, platform: widget.platform, backup: null, child: navigator!),
            ),
          },
        ),
        home: FutureBuilder<(DirectoryOpenResult, AppLockController)>(
          future: _open,
          builder: (context, snap) => switch (snap.data?.$1) {
            null when snap.hasError => _StartupError(
              error: snap.error,
              onRetry: () => _reopen(widget.platform.openDirectory),
            ),
            null => const _Splash(),
            DirectoryReady() => const HomeShell(),
            DirectoryKeyMissing() => _StartupError(
              missingKey: true,
              onReset: () => _reopen(widget.platform.resetDirectory),
              onRetry: () => _reopen(widget.platform.openDirectory),
            ),
            DirectoryFailed(:final error) => _StartupError(
              error: error,
              onRetry: () => _reopen(widget.platform.openDirectory),
            ),
          },
        ),
      ),
    );
  }
}

/// Màn khoá phủ lên TOÀN BỘ Navigator (mọi route, hộp thoại); giữ nguyên trạng thái điều hướng khi mở khoá. Phần bị
/// che bị loại khỏi cây ngữ nghĩa để trình đọc màn hình không đọc danh bạ sau màn khoá.
class _LockGate extends StatelessWidget {
  const _LockGate({required this.lock, required this.child});
  final AppLockController lock;
  final Widget child;

  @override
  Widget build(BuildContext context) {
    return ListenableBuilder(
      listenable: lock,
      builder: (context, child) => Stack(
        children: [
          ExcludeSemantics(excluding: lock.locked, child: child!),
          // Overlay riêng: ô nhập PIN cần Overlay (chọn chữ, con trỏ) mà ở đây nằm trên Navigator gốc.
          if (lock.locked)
            Positioned.fill(
              child: Overlay(
                initialEntries: [OverlayEntry(builder: (_) => LockScreen(controller: lock))],
              ),
            ),
        ],
      ),
      child: child,
    );
  }
}

class _Splash extends StatelessWidget {
  const _Splash();

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    return Scaffold(
      body: Center(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            const CircularProgressIndicator(),
            const SizedBox(height: TsSpace.s4),
            Text(l.startupOpening),
          ],
        ),
      ),
    );
  }
}

class _StartupError extends StatelessWidget {
  const _StartupError({this.error, this.missingKey = false, this.onReset, required this.onRetry});
  final Object? error;
  final bool missingKey;
  final VoidCallback? onReset;
  final VoidCallback onRetry;

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final p = context.palette;
    return Scaffold(
      body: EmptyState(
        icon: missingKey ? Icons.key_off_outlined : Icons.error_outline,
        title: l.startupErrorTitle,
        body: missingKey ? l.startupKeyMissing : describeError(l, error ?? Object()),
        action: Wrap(
          spacing: TsSpace.s2,
          runSpacing: TsSpace.s2,
          alignment: WrapAlignment.center,
          children: [
            OutlinedButton(onPressed: onRetry, child: Text(l.actionRetry)),
            if (onReset != null)
              FilledButton(
                style: dangerButtonStyle(p),
                onPressed: () async {
                  final ok = await confirmDanger(
                    context,
                    title: l.startupResetTitle,
                    body: l.startupResetConfirm,
                    action: l.startupResetAction,
                  );
                  if (ok) onReset!();
                },
                child: Text(l.startupResetAction),
              ),
          ],
        ),
      ),
    );
  }
}
