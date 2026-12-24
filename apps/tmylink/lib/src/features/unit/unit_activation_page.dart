import 'dart:async';

// ignore: deprecated_member_use
import 'package:flutter/material.dart';

import '../../../l10n/app_localizations.dart';
import '../../app_scope.dart';
import '../../bridge/generated/api/error.dart';
import '../../bridge/generated/api/unit_sync.dart' as rust;
import '../../services/device_key.dart';
import '../../services/unit_mode.dart';
import '../../ui/theme/app_theme.dart';
import '../../ui/widgets/feedback.dart';
import '../lock/set_pin_dialog.dart';
import '../sync/pair_dialogs.dart';
import '../unit_work/unit_status.dart' show unitLeaveText;

/// Câu báo lỗi kích hoạt cho người dùng (mã máy chủ: `docs/api/dong-bo.md` mục 2).
String unitErrorText(AppLocalizations l, Object e) {
  if (e is DeviceKeyException) {
    return switch (e.code) {
      'device_key.no_lock_screen' => l.unitErrNoLockScreen,
      _ => l.unitErrKeyStore,
    };
  }
  if (e is UnitLockRequired) return l.unitNeedLockBody;
  if (e is UnitSavedOnServerOnly) return l.unitErrSavedServerOnly;
  if (e is ApiError) {
    if (e.code == 'unit.mang') return l.unitErrNetwork;
    if (e.code == 'unit.may_chu') {
      // Chi tiết lõi: "máy chủ <trạng thái> <mã>" (`api/unit_sync.rs`); mã máy chủ: `server/src/phien.ts`, `index.ts`.
      final d = '${e.detail} ';
      if (d.contains(' 401 ma_khong_hop_le ')) return l.unitErrCode;
      // Lúc kích hoạt, 403 chỉ xảy ra khi tài khoản đã đủ 3 thiết bị.
      if (d.contains(' 403 khong_du_quyen ')) return l.unitErrTooManyDevices;
      if (d.contains(' 429 ')) return l.unitErrRateLimited;
      if (d.contains(' du_lieu_sai ')) return l.unitErrBadKey;
    }
    return l.unitErrGeneric(e.code);
  }
  return l.unitErrGeneric('internal');
}

/// Màn kích hoạt chế độ Đơn vị (TT4 mốc B): gõ/dán mã hoặc quét QR ⇒ sinh khoá thiết bị ⇒ kích hoạt ⇒ xác nhận họ tên +
/// đơn vị. Bắt buộc đã bật khoá app (PIN). Đã kích hoạt ⇒ hiện hồ sơ + "Rời đơn vị trên máy này".
class UnitActivationPage extends StatefulWidget {
  const UnitActivationPage({super.key, required this.unit, this.initialCode, this.canScan = false});

  final UnitActivator unit;

  /// Mã từ liên kết kích hoạt (App Link) - điền sẵn, người dùng vẫn bấm Kích hoạt.
  final String? initialCode;

  /// Có camera quét QR (Android).
  final bool canScan;

  @override
  State<UnitActivationPage> createState() => _UnitActivationPageState();
}

sealed class _View {
  const _View();
}

final class _Loading extends _View {
  const _Loading();
}

final class _Form extends _View {
  const _Form();
}

final class _Busy extends _View {
  const _Busy();
}

final class _Confirm extends _View {
  const _Confirm(this.profile);
  final UnitProfile profile;
}

final class _Active extends _View {
  const _Active(this.profile);
  final UnitProfile profile;
}

class _UnitActivationPageState extends State<UnitActivationPage> {
  late final TextEditingController _code = TextEditingController(text: widget.initialCode ?? '');
  _View _view = const _Loading();
  String? _error;

  @override
  void initState() {
    super.initState();
    _code.addListener(() => setState(() {}));
    unawaited(_load());
  }

  @override
  void dispose() {
    _code.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    final p = await widget.unit.current();
    if (!mounted) return;
    setState(
      () => _view = switch (p) {
        null => const _Form(),
        UnitProfile(confirmed: false) => _Confirm(p),
        _ => _Active(p),
      },
    );
  }

  Future<void> _setPin() async {
    final pin = await askNewPin(context);
    if (pin == null || !mounted) return;
    try {
      await AppScope.of(context).lock.setPin(pin);
    } on Object catch (e) {
      if (mounted) showError(context, e);
    }
  }

  Future<void> _scan() async {
    final l = AppLocalizations.of(context);
    final code = await Navigator.of(context).push<String>(
      MaterialPageRoute(
        builder: (_) => ScanQrPage(scan: rust.unitQrScanLuma, title: l.unitScanQr, help: l.unitScanHelp),
      ),
    );
    if (code != null && mounted) _code.text = code;
  }

  Future<void> _activate(String code) async {
    final l = AppLocalizations.of(context);
    setState(() {
      _view = const _Busy();
      _error = null;
    });
    try {
      final p = await widget.unit.activate(code);
      if (mounted) setState(() => _view = _Confirm(p));
    } on Object catch (e) {
      if (mounted) {
        setState(() {
          _view = const _Form();
          _error = unitErrorText(l, e);
        });
      }
    }
  }

  Future<void> _confirm() async {
    final l = AppLocalizations.of(context);
    try {
      final p = await widget.unit.confirm();
      if (!mounted) return;
      showInfo(context, l.unitActivatedInfo);
      setState(() => _view = _Active(p));
    } on Object catch (e) {
      if (mounted) showError(context, e);
    }
  }

  /// Rời màn ở bước xác nhận (Quay lại) = "Không phải tôi": không để máy ở trạng thái đã kích hoạt mà chưa ai xác nhận.
  Future<void> _notMeAndPop() async {
    await _notMe();
    if (mounted && _view is _Form) Navigator.of(context).pop();
  }

  Future<void> _notMe() async {
    final l = AppLocalizations.of(context);
    try {
      await widget.unit.leave();
    } on Object catch (e) {
      if (mounted) showError(context, e);
      return;
    }
    if (!mounted) return;
    showInfo(context, l.unitNotMeDone);
    setState(() => _view = const _Form());
  }

  Future<void> _leave() async {
    final l = AppLocalizations.of(context);
    final lock = AppScope.of(context).lock;
    final unsent = await AppScope.of(context).platform.unitData?.unsentWork() ?? 0;
    if (!mounted) return;
    final body = unitLeaveText(l, unsent);
    final ok = await confirmDanger(context, title: l.unitLeaveTitle, body: body, action: l.unitLeave);
    if (!ok || !mounted) return;
    if (lock.enabled && !await confirmCurrentPin(context, lock)) return;
    try {
      await widget.unit.leave();
    } on Object catch (e) {
      if (mounted) showError(context, e);
      return;
    }
    if (!mounted) return;
    showInfo(context, l.unitLeft);
    setState(() => _view = const _Form());
  }

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final narrow = MediaQuery.sizeOf(context).width < 600;
    return PopScope(
      canPop: _view is! _Confirm && _view is! _Busy,
      onPopInvokedWithResult: (didPop, _) {
        if (!didPop && _view is _Confirm) unawaited(_notMeAndPop());
      },
      child: _scaffold(context, l, narrow),
    );
  }

  Widget _scaffold(BuildContext context, AppLocalizations l, bool narrow) {
    return Scaffold(
      appBar: AppBar(title: Text(l.unitActivateTitle)),
      body: ListView(
        padding: EdgeInsets.symmetric(horizontal: narrow ? TsSpace.s4 : TsSpace.s6, vertical: TsSpace.s4),
        children: [
          Center(
            child: ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: 560),
              child: switch (_view) {
                _Loading() || _Busy() => _BusyView(text: _view is _Busy ? l.unitActivating : null),
                _Form() => _form(context, l),
                _Confirm(:final profile) => _ProfileCard(
                  profile: profile,
                  title: l.unitConfirmTitle,
                  body: l.unitConfirmBody,
                  actions: [
                    TextButton(
                      key: const ValueKey('unit-not-me'),
                      onPressed: () => unawaited(_notMe()),
                      child: Text(l.unitConfirmNo),
                    ),
                    FilledButton(
                      key: const ValueKey('unit-confirm'),
                      onPressed: () => unawaited(_confirm()),
                      child: Text(l.unitConfirmYes),
                    ),
                  ],
                ),
                _Active(:final profile) => _ProfileCard(
                  profile: profile,
                  title: profile.unitName,
                  body: profile.hardwareKey ? l.unitKeyHardware : l.unitKeySoftware,
                  actions: [
                    OutlinedButton.icon(
                      key: const ValueKey('unit-leave'),
                      icon: const Icon(Icons.logout),
                      onPressed: () => unawaited(_leave()),
                      label: Text(l.unitLeave),
                    ),
                  ],
                ),
              },
            ),
          ),
        ],
      ),
    );
  }

  Widget _form(BuildContext context, AppLocalizations l) {
    final lock = AppScope.of(context).lock;
    final text = _code.text;
    final code = text.trim().isEmpty ? null : widget.unit.parseCode(text);
    final invalid = text.trim().isNotEmpty && code == null;
    return ListenableBuilder(
      listenable: lock,
      builder: (context, _) => Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Text(l.unitActivateIntro, style: Theme.of(context).textTheme.bodyLarge),
          const SizedBox(height: TsSpace.s4),
          if (!lock.enabled) ...[
            Card(
              key: const ValueKey('unit-need-lock'),
              child: Padding(
                padding: const EdgeInsets.all(TsSpace.s4),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(l.unitNeedLockTitle, style: Theme.of(context).textTheme.titleMedium),
                    const SizedBox(height: TsSpace.s2),
                    Text(l.unitNeedLockBody),
                    const SizedBox(height: TsSpace.s3),
                    FilledButton.tonal(onPressed: () => unawaited(_setPin()), child: Text(l.unitSetPin)),
                  ],
                ),
              ),
            ),
            const SizedBox(height: TsSpace.s4),
          ],
          TextField(
            key: const ValueKey('unit-code'),
            controller: _code,
            autocorrect: false,
            enableSuggestions: false,
            textCapitalization: TextCapitalization.characters,
            decoration: InputDecoration(
              labelText: l.unitCodeLabel,
              hintText: l.unitCodeHint,
              errorText: invalid ? l.unitCodeInvalid : null,
              border: const OutlineInputBorder(),
            ),
          ),
          if (_error != null) ...[
            const SizedBox(height: TsSpace.s3),
            Text(
              _error!,
              key: const ValueKey('unit-error'),
              style: TextStyle(color: Theme.of(context).colorScheme.error),
            ),
          ],
          const SizedBox(height: TsSpace.s4),
          Wrap(
            alignment: WrapAlignment.end,
            spacing: TsSpace.s3,
            runSpacing: TsSpace.s3,
            children: [
              if (widget.canScan)
                OutlinedButton.icon(
                  icon: const Icon(Icons.qr_code_scanner),
                  onPressed: () => unawaited(_scan()),
                  label: Text(l.unitScanQr),
                ),
              FilledButton(
                key: const ValueKey('unit-activate'),
                onPressed: lock.enabled && code != null ? () => unawaited(_activate(code)) : null,
                child: Text(l.unitActivateAction),
              ),
            ],
          ),
        ],
      ),
    );
  }
}

class _BusyView extends StatelessWidget {
  const _BusyView({this.text});

  final String? text;

  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.symmetric(vertical: TsSpace.s6),
    child: Column(
      children: [
        const CircularProgressIndicator(),
        if (text != null) ...[const SizedBox(height: TsSpace.s4), Text(text!, textAlign: TextAlign.center)],
      ],
    ),
  );
}

class _ProfileCard extends StatelessWidget {
  const _ProfileCard({required this.profile, required this.title, required this.body, required this.actions});

  final UnitProfile profile;
  final String title;
  final String body;
  final List<Widget> actions;

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final t = Theme.of(context).textTheme;
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(TsSpace.s4),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Text(title, style: t.titleLarge),
            const SizedBox(height: TsSpace.s2),
            Text(body),
            const SizedBox(height: TsSpace.s4),
            ListTile(
              contentPadding: EdgeInsets.zero,
              leading: const Icon(Icons.person_outline),
              title: Text(profile.fullName),
              subtitle: Text(l.unitFullName),
            ),
            ListTile(
              contentPadding: EdgeInsets.zero,
              leading: const Icon(Icons.apartment),
              title: Text(profile.unitName),
              subtitle: Text(l.unitUnitName),
            ),
            const SizedBox(height: TsSpace.s3),
            Wrap(alignment: WrapAlignment.end, spacing: TsSpace.s3, runSpacing: TsSpace.s3, children: actions),
          ],
        ),
      ),
    );
  }
}
