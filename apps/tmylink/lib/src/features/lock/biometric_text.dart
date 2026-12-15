import '../../../l10n/app_localizations.dart';
import '../../services/app_lock.dart';

/// Chữ hộp xác thực sinh trắc từ tệp chuỗi `vi` (ADR-0021, phiếu KN-0057).
BiometricText biometricTextOf(AppLocalizations l) => BiometricText(
  reason: l.lockBiometricReason,
  title: l.lockBiometricTitle,
  hint: l.lockBiometricHint,
  cancel: l.lockBiometricCancel,
);
