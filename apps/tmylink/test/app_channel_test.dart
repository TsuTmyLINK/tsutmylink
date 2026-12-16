// Kênh dựng `TMY_CHANNEL` phải thật sự vào [appChannel]: giá trị này chọn luồng cập nhật (`platform_native.dart`).
// CI chạy thêm tệp này với `--dart-define=TMY_CHANNEL=play --dart-define=TMY_EXPECT_CHANNEL=play`.
import 'package:flutter_test/flutter_test.dart';
import 'package:tmylink/src/app_version.dart';

void main() {
  test('appChannel đúng kênh truyền lúc dựng, mặc định github', () {
    const expected = String.fromEnvironment('TMY_EXPECT_CHANNEL', defaultValue: 'github');
    expect(appChannel, expected);
  });
}
