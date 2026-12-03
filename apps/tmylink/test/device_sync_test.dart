import 'package:flutter/widgets.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:tmylink/l10n/app_localizations.dart';
import 'package:tmylink/src/services/device_sync.dart' show shortFingerprint;
import 'package:tmylink/src/ui/widgets/feedback.dart';

void main() {
  test('vân tay rút gọn 4 nhóm để đối chiếu bằng mắt', () {
    expect(shortFingerprint('ab12cd34ef567890${'0' * 48}'), 'AB12 CD34 EF56 7890');
    expect(shortFingerprint('AB1'), '');
  });

  test('mọi mã lỗi link.* người dùng có thể gặp đều có câu riêng (vi + en)', () async {
    for (final locale in const [Locale('vi'), Locale('en')]) {
      final l = await AppLocalizations.delegate.load(locale);
      for (final code in const [
        'link.bad_qr',
        'link.public_address',
        'link.expired',
        'link.no_network',
        'link.network',
        'link.timeout',
        'link.tls',
        'link.locked',
        'link.rejected',
        'link.schema_mismatch',
        'link.clock_skew',
        'link.bad_address',
        'link.identity',
        'link.corrupt',
      ]) {
        expect(describeErrorCode(l, code), isNot(l.errorUnknown), reason: '$locale $code');
      }
    }
  });
}
