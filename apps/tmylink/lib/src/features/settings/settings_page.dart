import 'dart:async';

// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:intl/intl.dart';

import '../../../l10n/app_localizations.dart';
import '../../app_scope.dart';
import '../../app_version.dart';
import '../../data/directory_repository.dart';
import '../../services/reminders.dart';
import '../../services/settings_store.dart';
import '../../services/tray_icon.dart';
import '../../services/unit_mode.dart';
import '../../services/update_gate.dart';
import '../../ui/layout.dart';
import '../../ui/theme/app_theme.dart';
import '../../ui/widgets/feedback.dart';
import '../../ui/widgets/page_title.dart';
import '../directory/my_systems.dart';
import '../lock/biometric_text.dart';
import '../lock/set_pin_dialog.dart';
import '../packs/import_pack.dart';
import '../sync/sync_page.dart';
import '../unit/unit_activation_page.dart';
import '../unit_work/unit_upload.dart';
import '../unit_work/unit_work_model.dart';
import '../update/update_lock.dart';
import 'backup_section.dart';

/// Màn Cài đặt: giao diện, khoá app, gói cấu hình đã cài, đồng bộ, sao lưu, giới thiệu.
class SettingsPage extends StatelessWidget {
  const SettingsPage({super.key, this.unitRole = UnitRole.unknown});

  /// Vai trò của tài khoản đơn vị trên máy này; chưa biết ⇒ chưa hiện việc cần quyền.
  final UnitRole unitRole;

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final scope = AppScope.of(context);
    final narrow = MediaQuery.sizeOf(context).width < 600;
    return ListenableBuilder(
      listenable: Listenable.merge([scope.settings, scope.lock]),
      builder: (context, _) => ListView(
        padding: EdgeInsets.symmetric(horizontal: narrow ? TsSpace.s4 : TsSpace.s6, vertical: TsSpace.s4),
        children: [
          Center(
            child: ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: 760),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  PageTitle(l.settingsTitle),
                  const SizedBox(height: TsSpace.s4),
                  _Section(title: l.settingsAppearance, children: [_ThemePicker()]),
                  _Section(
                    title: l.settingsSecurity,
                    children: [const _LockSettings(), if (scope.platform.guard.captureControl) const _CaptureSetting()],
                  ),
                  _Section(title: l.settingsReminders, children: const [_ReminderSettings()]),
                  _Section(title: l.mineTitle, children: const [_MySystemsEntry()]),
                  _Section(title: l.monitorSetting, children: const [_MonitorSettings()]),
                  _Section(title: l.unitSection, children: const [_UnitName()]),
                  _Section(title: l.settingsPacks, children: const [_PackList()]),
                  if (scope.sync != null)
                    _Section(
                      title: l.syncTitle,
                      children: [
                        ListTile(
                          leading: const Icon(Icons.devices),
                          title: Text(l.syncSettingsEntry),
                          subtitle: Text(l.syncOpenHelp),
                          trailing: const Icon(Icons.chevron_right),
                          onTap: () =>
                              Navigator.of(context)
                                  .push(MaterialPageRoute<void>(builder: (_) => SyncPage(sync: scope.sync!))),
                        ),
                      ],
                    ),
                  if (scope.platform.unit case final unit?)
                    _Section(
                      title: l.unitModeSection,
                      children: [_UnitModeEntry(unit: unit, role: unitRole)],
                    ),
                  if (scope.backup != null)
                    _Section(
                      title: l.backupTitle,
                      children: [BackupSection(backup: scope.backup!)],
                    ),
                  _Section(
                    title: l.settingsAbout,
                    children: [_About(coreVersion: scope.platform.coreVersion, updates: scope.updates)],
                  ),
                ],
              ),
            ),
          ),
        ],
      ),
    );
  }
}

class _Section extends StatelessWidget {
  const _Section({required this.title, required this.children});
  final String title;
  final List<Widget> children;

  @override
  Widget build(BuildContext context) {
    final t = Theme.of(context).textTheme;
    return Padding(
      padding: const EdgeInsets.only(bottom: TsSpace.s6),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Semantics(header: true, child: Text(title, style: t.titleMedium)),
          const SizedBox(height: TsSpace.s2),
          Card(
            child: Padding(
              padding: const EdgeInsets.symmetric(vertical: TsSpace.s2),
              child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: children),
            ),
          ),
        ],
      ),
    );
  }
}

/// Một dòng nhãn + điều khiển; xuống dòng khi hẹp (không chồng lấn ở 320 px).
class _Row extends StatelessWidget {
  const _Row({required this.label, required this.control});
  final String label;
  final Widget control;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.symmetric(horizontal: TsSpace.s4, vertical: TsSpace.s2),
      child: Wrap(
        alignment: WrapAlignment.spaceBetween,
        crossAxisAlignment: WrapCrossAlignment.center,
        spacing: TsSpace.s4,
        runSpacing: TsSpace.s2,
        children: [Text(label), control],
      ),
    );
  }
}

class _ThemePicker extends StatelessWidget {
  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final s = AppScope.of(context).settings;
    return _Row(
      label: l.settingsTheme,
      control: SegmentedButton<ThemeChoice>(
        showSelectedIcon: false,
        segments: [
          ButtonSegment(value: ThemeChoice.light, label: SegmentLabel(l.themeLight)),
          ButtonSegment(value: ThemeChoice.dark, label: SegmentLabel(l.themeDark)),
          ButtonSegment(value: ThemeChoice.system, label: SegmentLabel(l.themeSystem)),
        ],
        selected: {s.theme},
        onSelectionChanged: (v) => unawaited(s.setTheme(v.first)),
      ),
    );
  }
}

/// Nhắc việc: bật/tắt, nhắc trước mấy ngày, giờ nhắc, tình trạng lịch. Bật lần đầu ⇒ giải thích TRƯỚC rồi mới để hệ
/// điều hành hỏi quyền thông báo (Android 13+).
class _ReminderSettings extends StatelessWidget {
  const _ReminderSettings();

  Future<void> _toggle(BuildContext context, bool on) async {
    final scope = AppScope.of(context);
    if (!on) return scope.settings.setRemindersEnabled(false);
    final notifier = scope.platform.notifier;
    if (!await notifier.permitted()) {
      if (!context.mounted) return;
      final l = AppLocalizations.of(context);
      final go = await showDialog<bool>(
        context: context,
        builder: (c) => AppDialog(
          icon: const Icon(Icons.notifications_outlined),
          title: Text(l.reminderPermissionTitle),
          content: SizedBox(width: 440, child: Text(l.reminderPermissionBody)),
          actions: [
            TextButton(onPressed: () => Navigator.of(c).pop(false), child: Text(l.actionCancel)),
            FilledButton(onPressed: () => Navigator.of(c).pop(true), child: Text(l.reminderPermissionContinue)),
          ],
        ),
      );
      if (go != true) return;
      // Bị từ chối vẫn ghi "bật": màn hiện tình trạng "bị chặn" + cách bật lại, thay vì công tắc tự nhảy về.
      await notifier.requestPermission();
    }
    await scope.settings.setRemindersEnabled(true);
  }

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final scope = AppScope.of(context);
    final s = scope.settings;
    final r = scope.reminders;
    return ListenableBuilder(
      listenable: Listenable.merge([s, r]),
      builder: (context, _) => Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          SwitchListTile(
            key: const ValueKey('reminder-switch'),
            title: Text(l.reminderSetting),
            subtitle: Text(l.reminderSettingHelp),
            value: s.remindersEnabled,
            onChanged: r.state == ReminderState.unsupported ? null : (v) => unawaited(_toggle(context, v)),
          ),
          if (s.remindersEnabled && r.state != ReminderState.unsupported) ...[
            Padding(
              padding: const EdgeInsets.symmetric(horizontal: TsSpace.s4, vertical: TsSpace.s2),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(l.reminderMilestones),
                  const SizedBox(height: TsSpace.s2),
                  Wrap(
                    spacing: TsSpace.s2,
                    runSpacing: TsSpace.s2,
                    children: [
                      for (final d in SettingsStore.reminderMilestoneChoices)
                        FilterChip(
                          key: ValueKey('reminder-milestone-$d'),
                          label: Text(d == 0 ? l.reminderMilestoneOnDue : l.reminderMilestoneDays(d)),
                          selected: s.reminderMilestones.contains(d),
                          onSelected: (on) => unawaited(s.setReminderMilestone(d, on: on)),
                        ),
                    ],
                  ),
                  const SizedBox(height: TsSpace.s1),
                  Text(l.reminderMilestonesHelp, style: Theme.of(context).textTheme.bodySmall),
                ],
              ),
            ),
            SwitchListTile(
              key: const ValueKey('reminder-no-due'),
              title: Text(l.reminderNoDueSetting),
              subtitle: Text(l.reminderNoDueSettingHelp),
              value: s.reminderNoDue,
              onChanged: (v) => unawaited(s.setReminderNoDue(v)),
            ),
            _Row(
              label: l.reminderHourLabel,
              control: DropdownButton<int>(
                key: const ValueKey('reminder-hour'),
                value: s.reminderHour,
                items: [
                  for (final h in SettingsStore.reminderHourChoices)
                    DropdownMenuItem(value: h, child: Text(l.reminderHourValue(h))),
                ],
                onChanged: (v) => v == null ? null : unawaited(s.setReminderHour(v)),
              ),
            ),
          ],
          _ReminderStatus(state: r.state, count: r.scheduledCount, onRetry: () => unawaited(r.reschedule())),
        ],
      ),
    );
  }
}

/// Giám sát truy cập (ADR-0007): công tắc tổng mặc định TẮT, bật phải qua hộp thoại giải thích; chu kỳ, ngưỡng chậm,
/// (Android) dữ liệu di động.
class _MonitorSettings extends StatelessWidget {
  const _MonitorSettings();

  Future<void> _toggle(BuildContext context, bool on) async {
    final scope = AppScope.of(context);
    if (!on) return scope.monitor.setEnabled(false);
    if (!await confirmMonitoring(context) || !context.mounted) return;
    try {
      await scope.monitor.setEnabled(true);
    } on Object catch (e) {
      if (context.mounted) showError(context, e);
    }
  }

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final scope = AppScope.of(context);
    final s = scope.settings;
    final m = scope.monitor;
    return ListenableBuilder(
      listenable: Listenable.merge([s, m, scope.changes]),
      builder: (context, _) => Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          SwitchListTile(
            key: const ValueKey('monitor-switch'),
            title: Text(l.monitorSetting),
            subtitle: Text(l.monitorSettingHelp),
            isThreeLine: true,
            value: m.enabled,
            onChanged: (v) => unawaited(_toggle(context, v)),
          ),
          if (m.enabled) ...[
            _Row(
              label: l.monitorIntervalLabel,
              control: DropdownButton<int>(
                key: const ValueKey('monitor-interval'),
                value: s.monitorIntervalMin,
                items: [
                  for (final v in SettingsStore.monitorIntervalChoices)
                    DropdownMenuItem(value: v, child: Text(l.monitorIntervalValue(v))),
                ],
                onChanged: (v) => v == null ? null : unawaited(s.setMonitorIntervalMin(v)),
              ),
            ),
            _Row(
              label: l.monitorSlowLabel,
              control: DropdownButton<int>(
                key: const ValueKey('monitor-slow'),
                value: s.monitorSlowMs,
                items: [
                  for (final v in SettingsStore.monitorSlowChoices)
                    DropdownMenuItem(value: v, child: Text(l.monitorSlowValue(v ~/ 1000))),
                ],
                onChanged: (v) => v == null ? null : unawaited(s.setMonitorSlowMs(v)),
              ),
            ),
            if (m.background.osScheduled)
              SwitchListTile(
                key: const ValueKey('monitor-metered'),
                title: Text(l.monitorMetered),
                subtitle: Text(l.monitorMeteredHelp),
                value: s.monitorAllowMetered,
                onChanged: (v) => unawaited(s.setMonitorAllowMetered(v)),
              )
            else
              ListTile(leading: const Icon(Icons.info_outline), title: Text(l.monitorDesktopNote)),
          ],
          FutureBuilder<List<SystemDto>>(
            // Khoá theo lượt thay đổi danh bạ: bật/tắt giám sát từng hệ thống cập nhật số ngay.
            key: ValueKey(scope.changes.revision),
            future: scope.repository.systems(),
            builder: (context, snap) {
              final n = snap.data?.where((x) => x.monitor).length;
              if (n == null) return const SizedBox.shrink();
              return ListTile(
                key: const ValueKey('monitor-count'),
                leading: const Icon(Icons.monitor_heart_outlined),
                title: Text(l.monitorSystemsCount(n)),
              );
            },
          ),
        ],
      ),
    );
  }
}

/// Lối vào màn chọn "Hệ thống của tôi", kèm số đã chọn.
class _MySystemsEntry extends StatelessWidget {
  const _MySystemsEntry();

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final scope = AppScope.of(context);
    return ListenableBuilder(
      listenable: scope.changes,
      builder: (context, _) => FutureBuilder<(Set<String>, List<SystemDto>)>(
        key: ValueKey(scope.changes.revision),
        future: (scope.repository.mySystems(), scope.repository.systems()).wait,
        builder: (context, snap) => ListTile(
          key: const ValueKey('settings-mine'),
          leading: const Icon(Icons.checklist),
          title: Text(l.mineChoose),
          subtitle: switch (snap.data) {
            (final mine, _) when mine.isEmpty => Text(l.mineNone),
            (final mine, final all) => Text(l.mineCount(mine.length, all.length)),
            null => null,
          },
          trailing: const Icon(Icons.chevron_right),
          onTap: () => unawaited(openMySystems(context)),
        ),
      ),
    );
  }
}

/// Tên đơn vị in ở đầu bảng theo dõi, đôn đốc (ADR-0019 mục 2.4 điểm 9).
class _UnitName extends StatefulWidget {
  const _UnitName();

  @override
  State<_UnitName> createState() => _UnitNameState();
}

class _UnitNameState extends State<_UnitName> {
  Future<void> _edit(String current) async {
    final scope = AppScope.of(context);
    final name = await showDialog<String>(
      context: context,
      builder: (_) => _UnitNameDialog(current: current),
    );
    // Không đổi thì không ghi: ghi là tách khỏi tên trong gói cấu hình.
    if (name == null || name.trim() == current || !mounted) return;
    try {
      await scope.repository.setUnitName(name);
      scope.changes.bump();
    } on Object catch (e) {
      if (mounted) showError(context, e);
    }
  }

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final scope = AppScope.of(context);
    return ListenableBuilder(
      listenable: scope.changes,
      builder: (context, _) => FutureBuilder<String>(
        // Cài/gỡ gói, đồng bộ, khôi phục đều đổi được tên đơn vị.
        key: ValueKey(scope.changes.revision),
        future: scope.repository.unitName(),
        builder: (context, snap) {
          final name = snap.data;
          return ListTile(
            key: const ValueKey('unit-name'),
            leading: const Icon(Icons.apartment),
            title: Text(switch (name) {
              null => l.unitNameTitle,
              '' => l.unitNameEmpty,
              _ => name,
            }),
            subtitle: Text(snap.hasError ? describeError(l, snap.error!) : l.unitNameHelp),
            trailing: const Icon(Icons.edit_outlined),
            onTap: name == null ? null : () => unawaited(_edit(name)),
          );
        },
      ),
    );
  }
}

class _UnitNameDialog extends StatefulWidget {
  const _UnitNameDialog({required this.current});
  final String current;

  @override
  State<_UnitNameDialog> createState() => _UnitNameDialogState();
}

class _UnitNameDialogState extends State<_UnitNameDialog> {
  late final _text = TextEditingController(text: widget.current);

  @override
  void dispose() {
    _text.dispose();
    super.dispose();
  }

  void _save() => Navigator.of(context).pop(_text.text);

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    return AppDialog(
      title: Text(l.unitNameTitle),
      content: SizedBox(
        width: 440,
        child: TextField(
          key: const ValueKey('unit-name-field'),
          controller: _text,
          autofocus: true,
          maxLength: maxUnitNameLength,
          decoration: InputDecoration(labelText: l.unitNameTitle, hintText: l.unitNameHint),
          onSubmitted: (_) => _save(),
        ),
      ),
      actions: [
        TextButton(onPressed: () => Navigator.of(context).pop(), child: Text(l.actionCancel)),
        FilledButton(key: const ValueKey('unit-name-save'), onPressed: _save, child: Text(l.actionSave)),
      ],
    );
  }
}

class _ReminderStatus extends StatelessWidget {
  const _ReminderStatus({required this.state, required this.count, required this.onRetry});
  final ReminderState state;
  final int count;
  final VoidCallback onRetry;

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final p = context.palette;
    final (IconData icon, Color color, String text, bool retry) = switch (state) {
      ReminderState.off => (Icons.notifications_off_outlined, p.textMuted, '', false),
      ReminderState.unsupported => (Icons.info_outline, p.textMuted, l.reminderUnsupported, false),
      ReminderState.blocked => (Icons.notifications_paused_outlined, p.warning, l.reminderBlocked, true),
      ReminderState.active => (Icons.notifications_active_outlined, p.success, l.reminderActive(count), false),
      ReminderState.failed => (Icons.error_outline, p.danger, l.reminderFailed, true),
    };
    if (text.isEmpty) return const SizedBox.shrink();
    return ListTile(
      key: const ValueKey('reminder-status'),
      leading: Icon(icon, color: color),
      title: Text(text),
      trailing: retry ? TextButton(onPressed: onRetry, child: Text(l.reminderRetry)) : null,
    );
  }
}

class _LockSettings extends StatefulWidget {
  const _LockSettings();

  @override
  State<_LockSettings> createState() => _LockSettingsState();
}

class _LockSettingsState extends State<_LockSettings> {
  Future<bool>? _bio;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    _bio ??= AppScope.of(context).platform.biometric.available();
  }

  Future<void> _enable() async {
    final pin = await askNewPin(context);
    if (pin == null || !mounted) return;
    final l = AppLocalizations.of(context);
    try {
      await AppScope.of(context).lock.setPin(pin);
      if (mounted) showInfo(context, l.lockEnabledInfo);
    } on Object catch (e) {
      if (mounted) showError(context, e);
    }
  }

  Future<void> _disable() async {
    final l = AppLocalizations.of(context);
    final scope = AppScope.of(context);
    final lock = scope.lock;
    // Chế độ Đơn vị bắt buộc khoá app (TT4): rời đơn vị trước rồi mới tắt được.
    if (await scope.platform.unit?.hasLocalData() ?? false) {
      if (mounted) showInfo(context, l.unitLockRequired);
      return;
    }
    if (!mounted) return;
    final ok = await confirmDanger(context, title: l.lockDisableTitle, body: l.lockDisableBody, action: l.lockDisable);
    if (!ok || !mounted) return;
    if (await confirmCurrentPin(context, lock)) await lock.disable();
  }

  Future<void> _changePin() async {
    final lock = AppScope.of(context).lock;
    if (await confirmCurrentPin(context, lock) && mounted) await _enable();
  }

  Future<void> _toggleBiometric(bool v) async {
    final scope = AppScope.of(context);
    final l = AppLocalizations.of(context);
    if (v && !await scope.platform.biometric.authenticate(biometricTextOf(l))) return;
    await scope.settings.setBiometricEnabled(v);
  }

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final scope = AppScope.of(context);
    final lock = scope.lock;
    // Tự lắng nghe: widget này là `const` trong trang nên không được dựng lại theo trang cha.
    return ListenableBuilder(
      listenable: Listenable.merge([lock, scope.settings]),
      builder: (context, _) => Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          SwitchListTile(
            key: const ValueKey('lock-switch'),
            title: Text(l.lockSetting),
            subtitle: Text(l.lockSettingHelp),
            value: lock.enabled,
            onChanged: (v) => unawaited(v ? _enable() : _disable()),
          ),
          if (lock.enabled) ...[
            FutureBuilder<bool>(
              future: _bio,
              builder: (context, snap) => snap.data ?? false
                  ? SwitchListTile(
                      title: Text(l.lockBiometric),
                      value: scope.settings.biometricEnabled,
                      onChanged: (v) => unawaited(_toggleBiometric(v)),
                    )
                  : const SizedBox.shrink(),
            ),
            ListTile(
              leading: const Icon(Icons.password),
              title: Text(l.lockChangePin),
              onTap: () => unawaited(_changePin()),
            ),
            ListTile(leading: const Icon(Icons.lock_outline), title: Text(l.lockNow), onTap: lock.lock),
          ],
        ],
      ),
    );
  }
}

/// Chụp màn hình (Android, P11 - MASVS PLATFORM-3): mặc định CHẶN (`FLAG_SECURE`, chủ dự án chốt 09/12/2026). Cho phép là hạ
/// bảo vệ ⇒ hộp giải thích + PIN hiện tại khi đã bật khoá app (người cầm máy đang mở không tự mở được). Chặn lại thì không hỏi.
class _CaptureSetting extends StatefulWidget {
  const _CaptureSetting();

  @override
  State<_CaptureSetting> createState() => _CaptureSettingState();
}

class _CaptureSettingState extends State<_CaptureSetting> {
  bool? _allow;
  bool _loaded = false;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (!_loaded) {
      _loaded = true;
      unawaited(
        AppScope.of(context).platform.guard.captureAllowed().then((v) {
          if (mounted) setState(() => _allow = v);
        }),
      );
    }
  }

  Future<void> _toggle(bool allow) async {
    final scope = AppScope.of(context);
    final l = AppLocalizations.of(context);
    if (allow) {
      final ok = await confirmDanger(
        context,
        title: l.captureEnableTitle,
        body: l.captureEnableBody,
        action: l.captureEnable,
      );
      if (!ok || !mounted) return;
      if (scope.lock.enabled && !await confirmCurrentPin(context, scope.lock)) return;
    }
    try {
      await scope.platform.guard.setCaptureAllowed(allow);
      if (mounted) setState(() => _allow = allow);
    } on Object catch (e) {
      if (mounted) showError(context, e);
    }
  }

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final allow = _allow;
    return SwitchListTile(
      key: const ValueKey('capture-switch'),
      title: Text(l.captureSetting),
      subtitle: Text(l.captureSettingHelp),
      value: allow ?? false,
      onChanged: allow == null ? null : (v) => unawaited(_toggle(v)),
    );
  }
}

class _PackList extends StatefulWidget {
  const _PackList();

  @override
  State<_PackList> createState() => _PackListState();
}

class _PackListState extends State<_PackList> {
  Future<List<InstalledPackDto>>? _packs;
  DirectoryChanges? _changes;
  DirectoryRepository? _repo;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    _repo = AppScope.of(context).repository;
    final changes = AppScope.of(context).changes;
    if (!identical(changes, _changes)) {
      _changes?.removeListener(_reload);
      _changes = changes..addListener(_reload);
      _reload();
    }
  }

  @override
  void dispose() {
    _changes?.removeListener(_reload);
    super.dispose();
  }

  void _reload() {
    if (!mounted) return;
    setState(() {
      _packs = _repo!.installedPacks();
    });
  }

  Future<void> _remove(InstalledPackDto p) async {
    final l = AppLocalizations.of(context);
    final scope = AppScope.of(context);
    final ok = await confirmDanger(
      context,
      title: l.packRemoveTitle,
      body: l.packRemoveBody(p.publisher),
      action: l.packRemove,
    );
    if (!ok) return;
    try {
      await scope.repository.removePack(p.packId);
      scope.changes.bump();
    } on Object catch (e) {
      if (mounted) showError(context, e);
    }
  }

  Future<void> _revokePrivate(InstalledPackDto p) async {
    final scope = AppScope.of(context);
    try {
      await scope.repository.setPackPrivateOk(p.packId, ok: false);
      scope.changes.bump();
    } on Object catch (e) {
      if (mounted) showError(context, e);
    }
  }

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final p = context.palette;
    final date = DateFormat.yMd(Localizations.localeOf(context).toLanguageTag());
    return FutureBuilder<List<InstalledPackDto>>(
      future: _packs,
      builder: (context, snap) {
        final packs = snap.data ?? const [];
        return Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            if (snap.hasError)
              ListTile(title: Text(describeError(l, snap.error!)))
            else if (packs.isEmpty)
              ListTile(
                title: Text(l.packNone, style: TextStyle(color: p.textSecondary)),
              ),
            for (final pk in packs)
              ListTile(
                leading: const Icon(Icons.verified_outlined),
                title: Text(pk.publisher),
                subtitle: Text(
                  '${l.packSerial}: ${pk.serial} · '
                  '${l.packExpires(date.format(DateTime.fromMillisecondsSinceEpoch(pk.expiresMs)))}\n'
                  '${pk.signerFingerprints.join('\n')}',
                ),
                isThreeLine: true,
                trailing: IconButton(
                  tooltip: l.packRemoveTooltip(pk.publisher),
                  icon: Icon(Icons.delete_outline, color: p.danger),
                  onPressed: () => unawaited(_remove(pk)),
                ),
              ),
            for (final pk in packs.where((x) => x.privateOk))
              ListTile(
                key: ValueKey('pack-private-${pk.packId}'),
                leading: Icon(Icons.lan_outlined, color: p.warning),
                title: Text(l.packPrivateAllowed(pk.privateTargets.length)),
                subtitle: Text(pk.privateTargets.join(', ')),
                trailing: TextButton(onPressed: () => unawaited(_revokePrivate(pk)), child: Text(l.packPrivateRevoke)),
              ),
            Padding(
              padding: const EdgeInsets.symmetric(horizontal: TsSpace.s4, vertical: TsSpace.s2),
              child: Align(
                alignment: Alignment.centerLeft,
                child: OutlinedButton.icon(
                  onPressed: () => unawaited(importPack(context)),
                  icon: const Icon(Icons.file_open_outlined),
                  label: Text(l.packImport),
                ),
              ),
            ),
          ],
        );
      },
    );
  }
}

class _About extends StatelessWidget {
  const _About({required this.coreVersion, required this.updates});
  final String coreVersion;
  final UpdateGateController updates;

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final p = context.palette;
    return Padding(
      padding: const EdgeInsets.symmetric(horizontal: TsSpace.s4, vertical: TsSpace.s2),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          // Huy hiệu "bản cũ" cạnh số phiên bản (APP_INTEGRITY.md mục 2.6).
          ListenableBuilder(
            listenable: updates,
            builder: (context, _) => Row(
              children: [
                Flexible(child: Text(l.aboutAppVersion(appVersion), key: const ValueKey('about-app-version'))),
                if (updates.badge != UpdateBadge.none) ...[
                  const SizedBox(width: TsSpace.s2),
                  UpdateBadgeIcon(badge: updates.badge, size: 20),
                ],
              ],
            ),
          ),
          const SizedBox(height: TsSpace.s1),
          Text(l.aboutVersion(coreVersion), style: TextStyle(color: p.textSecondary)),
          const SizedBox(height: TsSpace.s2),
          Text(l.aboutPrivacy, style: TextStyle(color: p.textSecondary)),
        ],
      ),
    );
  }
}

/// Lối vào chế độ Đơn vị (chỉ bản dựng `TMY_UNIT=staging`, TT4).
class _UnitModeEntry extends StatefulWidget {
  const _UnitModeEntry({required this.unit, required this.role});
  final UnitRole role;

  final UnitActivator unit;

  @override
  State<_UnitModeEntry> createState() => _UnitModeEntryState();
}

class _UnitModeEntryState extends State<_UnitModeEntry> {
  late Future<UnitProfile?> _profile = widget.unit.current();

  Future<void> _open() async {
    await Navigator.of(context).push(
      MaterialPageRoute<void>(
        builder: (_) =>
            UnitActivationPage(unit: widget.unit, canScan: Theme.of(context).platform == TargetPlatform.android),
      ),
    );
    if (!mounted) return;
    final next = widget.unit.current();
    setState(() {
      _profile = next;
    });
  }

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    return FutureBuilder<UnitProfile?>(
      future: _profile,
      builder: (context, snap) => Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          ListTile(
            key: const ValueKey('unit-entry'),
            leading: const Icon(Icons.apartment),
            title: Text(switch (snap.data) {
              UnitProfile(confirmed: true, :final unitName) => l.unitModeActiveEntry(unitName),
              _ => l.unitModeEntry,
            }),
            subtitle: Text(l.unitModeEntryHelp),
            trailing: const Icon(Icons.chevron_right),
            onTap: () => unawaited(_open()),
          ),
          if (snap.data case UnitProfile(confirmed: true) && final profile) ...[
            if (AppScope.of(context).platform.unitData case final repo? when UnitPermissions.canCreate(widget.role))
              ListTile(
                key: const ValueKey('unit-upload-entry'),
                leading: const Icon(Icons.drive_folder_upload_outlined),
                title: Text(l.upTitle),
                subtitle: Text(l.upEntryHelp),
                trailing: const Icon(Icons.chevron_right),
                onTap: () => unawaited(
                  Navigator.of(context).push(
                    MaterialPageRoute<void>(
                      builder: (_) => UnitUploadPage(repo: repo, profile: profile),
                    ),
                  ),
                ),
              ),
            const _AutostartSwitch(),
          ],
        ],
      ),
    );
  }
}

/// Windows, chế độ Đơn vị: mở ẩn ở khay khi đăng nhập (TT5 B3b). Ẩn khi nền tảng/kênh không hỗ trợ.
class _AutostartSwitch extends StatefulWidget {
  const _AutostartSwitch();

  @override
  State<_AutostartSwitch> createState() => _AutostartSwitchState();
}

class _AutostartSwitchState extends State<_AutostartSwitch> {
  bool _asked = false;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (_asked) return;
    _asked = true;
    // Người dùng có thể vừa tắt/bật trong Cài đặt Windows.
    unawaited(AppScope.of(context).platform.tray.refreshAutostart());
  }

  Future<void> _toggle(bool on) async {
    final scope = AppScope.of(context);
    await scope.settings.setUnitAutostart(on);
    await scope.platform.tray.setAutostart(on);
  }

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    return ValueListenableBuilder(
      valueListenable: AppScope.of(context).platform.tray.autostart,
      builder: (context, state, _) => state == AutostartState.unsupported
          ? const SizedBox.shrink()
          : SwitchListTile(
              key: const ValueKey('unit-autostart'),
              title: Text(l.uwAutostart),
              subtitle: Text(state == AutostartState.blocked ? l.uwAutostartBlocked : l.uwAutostartHelp),
              value: state == AutostartState.on,
              // Bị tắt trong Cài đặt Windows ⇒ chỉ bật lại được ở đó.
              onChanged: state == AutostartState.blocked ? null : (v) => unawaited(_toggle(v)),
            ),
    );
  }
}
