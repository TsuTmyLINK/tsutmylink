import 'dart:async';

import 'package:flutter/material.dart';
import 'package:intl/intl.dart';

import '../../../l10n/app_localizations.dart';
import '../../app_scope.dart';
import '../../data/directory_repository.dart';
import '../../services/reminders.dart';
import '../../services/settings_store.dart';
import '../../ui/theme/app_theme.dart';
import '../../ui/widgets/feedback.dart';
import '../lock/set_pin_dialog.dart';
import '../packs/import_pack.dart';

/// Màn Cài đặt: giao diện, ngôn ngữ, khoá app, gói cấu hình đã cài, giới thiệu.
class SettingsPage extends StatelessWidget {
  const SettingsPage({super.key});

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final scope = AppScope.of(context);
    final t = Theme.of(context).textTheme;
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
                  Semantics(header: true, child: Text(l.settingsTitle, style: t.headlineSmall)),
                  const SizedBox(height: TsSpace.s4),
                  _Section(title: l.settingsAppearance, children: [_ThemePicker(), _LanguagePicker()]),
                  _Section(title: l.settingsSecurity, children: const [_LockSettings()]),
                  _Section(title: l.settingsReminders, children: const [_ReminderSettings()]),
                  _Section(title: l.settingsPacks, children: const [_PackList()]),
                  _Section(
                    title: l.settingsAbout,
                    children: [_About(coreVersion: scope.platform.coreVersion)],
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
          ButtonSegment(value: ThemeChoice.system, label: Text(l.themeSystem)),
          ButtonSegment(value: ThemeChoice.light, label: Text(l.themeLight)),
          ButtonSegment(value: ThemeChoice.dark, label: Text(l.themeDark)),
        ],
        selected: {s.theme},
        onSelectionChanged: (v) => unawaited(s.setTheme(v.first)),
      ),
    );
  }
}

class _LanguagePicker extends StatelessWidget {
  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final s = AppScope.of(context).settings;
    return _Row(
      label: l.settingsLanguage,
      control: SegmentedButton<String>(
        showSelectedIcon: false,
        segments: [
          ButtonSegment(value: '', label: Text(l.languageSystem)),
          // Tên ngôn ngữ viết bằng chính ngôn ngữ đó (không dịch).
          ButtonSegment(value: 'vi', label: Text(l.languageVi)),
          ButtonSegment(value: 'en', label: Text(l.languageEn)),
        ],
        selected: {s.locale?.languageCode ?? ''},
        onSelectionChanged: (v) => unawaited(s.setLocale(v.first.isEmpty ? null : Locale(v.first))),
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
        builder: (c) => AlertDialog(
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
            _Row(
              label: l.reminderLeadDays,
              control: DropdownButton<int>(
                key: const ValueKey('reminder-lead'),
                value: s.reminderLeadDays,
                items: [
                  for (final d in SettingsStore.reminderLeadChoices)
                    DropdownMenuItem(value: d, child: Text(l.reminderLeadValue(d))),
                ],
                onChanged: (v) => v == null ? null : unawaited(s.setReminderLeadDays(v)),
              ),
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
    final lock = AppScope.of(context).lock;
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
    if (v && !await scope.platform.biometric.authenticate(l.lockBiometricReason)) return;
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
  const _About({required this.coreVersion});
  final String coreVersion;

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final p = context.palette;
    return Padding(
      padding: const EdgeInsets.symmetric(horizontal: TsSpace.s4, vertical: TsSpace.s2),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(l.aboutVersion(coreVersion)),
          const SizedBox(height: TsSpace.s2),
          Text(l.aboutPrivacy, style: TextStyle(color: p.textSecondary)),
        ],
      ),
    );
  }
}
