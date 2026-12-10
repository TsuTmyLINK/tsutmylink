// Nút "Ủng hộ" theo kênh dựng (PRODUCT_POLICY 3.9). CI chạy thêm tệp này với `--dart-define=TMY_CHANNEL=play`.
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:tmylink/src/app_version.dart';
import 'package:tmylink/src/features/external/open_external.dart';

import 'support.dart';

void main() {
  testWidgets('Cài đặt > Giới thiệu: kênh play/appstore không có nút Ủng hộ', (tester) async {
    await pumpApp(tester, size: const Size(1366, 6000));
    await tester.tap(find.text('Cài đặt').first);
    await tester.pumpAndSettle();
    // Mốc chứng minh mục Giới thiệu đã được dựng (trang cuộn lười), tránh test xanh giả.
    expect(find.textContaining(appVersion), findsWidgets);
    expect(
      find.byKey(const ValueKey('support-button'), skipOffstage: false),
      supportEnabledFor(appChannel) ? findsOneWidget : findsNothing,
    );
  });
}
