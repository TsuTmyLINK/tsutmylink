// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../../../l10n/app_localizations.dart';
import '../../services/app_lock.dart';
import '../../ui/layout.dart';
import '../../ui/theme/app_theme.dart';

/// Hộp thoại đặt PIN mới (nhập hai lần, 4-12 chữ số). Trả PIN hoặc `null` khi huỷ.
Future<String?> askNewPin(BuildContext context) =>
    showDialog<String>(context: context, builder: (_) => const SetPinDialog());

class SetPinDialog extends StatefulWidget {
  const SetPinDialog({super.key});

  @override
  State<SetPinDialog> createState() => _SetPinDialogState();
}

class _SetPinDialogState extends State<SetPinDialog> {
  final _a = TextEditingController();
  final _b = TextEditingController();
  String? _error;

  @override
  void dispose() {
    _a.dispose();
    _b.dispose();
    super.dispose();
  }

  void _submit() {
    final l = AppLocalizations.of(context);
    final pin = _a.text;
    if (!RegExp(r'^[0-9]{4,12}$').hasMatch(pin)) {
      setState(() => _error = l.pinRule);
      return;
    }
    if (pin != _b.text) {
      setState(() => _error = l.pinMismatch);
      return;
    }
    Navigator.of(context).pop(pin);
  }

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    InputDecoration deco(String label, {String? error}) => InputDecoration(labelText: label, errorText: error);
    final formatters = [FilteringTextInputFormatter.digitsOnly, LengthLimitingTextInputFormatter(12)];
    return AppDialog(
      title: Text(l.pinSetTitle),
      content: SizedBox(
        width: 400,
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Text(l.pinSetBody),
            const SizedBox(height: TsSpace.s4),
            TextField(
              key: const ValueKey('pin-new'),
              controller: _a,
              autofocus: true,
              obscureText: true,
              keyboardType: TextInputType.number,
              inputFormatters: formatters,
              decoration: deco(l.pinNew),
            ),
            const SizedBox(height: TsSpace.s3),
            TextField(
              key: const ValueKey('pin-confirm'),
              controller: _b,
              obscureText: true,
              keyboardType: TextInputType.number,
              inputFormatters: formatters,
              decoration: deco(l.pinConfirm, error: _error),
              onSubmitted: (_) => _submit(),
            ),
          ],
        ),
      ),
      actions: [
        TextButton(onPressed: () => Navigator.of(context).pop(), child: Text(l.actionCancel)),
        FilledButton(key: const ValueKey('pin-save'), onPressed: _submit, child: Text(l.actionSave)),
      ],
    );
  }
}

/// Hộp thoại nhập PIN hiện tại trước thao tác nhạy cảm (tắt khoá, đổi PIN). Trả `true` khi PIN đúng.
Future<bool> confirmCurrentPin(BuildContext context, AppLockController lock) async =>
    await showDialog<bool>(
      context: context,
      builder: (_) => CurrentPinDialog(lock: lock),
    ) ??
    false;

class CurrentPinDialog extends StatefulWidget {
  const CurrentPinDialog({required this.lock, super.key});

  final AppLockController lock;

  @override
  State<CurrentPinDialog> createState() => _CurrentPinDialogState();
}

class _CurrentPinDialogState extends State<CurrentPinDialog> {
  final _pin = TextEditingController();
  String? _error;
  bool _busy = false;

  @override
  void dispose() {
    _pin.dispose();
    super.dispose();
  }

  Future<void> _submit() async {
    if (_busy) return;
    final l = AppLocalizations.of(context);
    setState(() => _busy = true);
    final r = await widget.lock.checkPin(_pin.text);
    if (!mounted) return;
    if (r is PinAccepted) {
      Navigator.of(context).pop(true);
      return;
    }
    _pin.clear();
    setState(() {
      _busy = false;
      _error = switch (r) {
        PinRejected(:final waitSeconds) when waitSeconds > 0 => l.lockWait(waitSeconds),
        PinRejected(:final failures) => l.lockWrongPin(failures),
        PinLockedOut(:final waitSeconds) => l.lockWait(waitSeconds),
        _ => null,
      };
    });
  }

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    return AppDialog(
      title: Text(l.pinCurrentTitle),
      content: ConstrainedBox(
        constraints: const BoxConstraints(maxWidth: 360),
        child: TextField(
          key: const ValueKey('pin-current'),
          controller: _pin,
          autofocus: true,
          obscureText: true,
          keyboardType: TextInputType.number,
          inputFormatters: [FilteringTextInputFormatter.digitsOnly, LengthLimitingTextInputFormatter(12)],
          decoration: InputDecoration(labelText: l.pinCurrent, errorText: _error),
          onSubmitted: (_) => _submit(),
        ),
      ),
      actions: [
        TextButton(onPressed: () => Navigator.of(context).pop(false), child: Text(l.actionCancel)),
        FilledButton(
          key: const ValueKey('pin-current-ok'),
          onPressed: _busy ? null : _submit,
          child: Text(l.actionContinue),
        ),
      ],
    );
  }
}
