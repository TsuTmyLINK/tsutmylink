/// Phiên bản app đang chạy (khuôn `YY.M.DDNN`, `VERSIONING.md` mục 2) - PHẢI khớp `version:` của `pubspec.yaml` (test
/// `update_gate_test` kiểm). Biến dựng `TMY_APP_VERSION` chỉ dùng cho test cổng phát hành "bản cũ thấy yêu cầu cập nhật"
/// (`APP_INTEGRITY.md` mục 6): dựng với phiên bản giả lập thấp hơn.
const appVersion = String.fromEnvironment('TMY_APP_VERSION', defaultValue: '26.12.1001');

/// Kênh phát hành (biết lúc dựng): `github` (GitHub Releases / winget / Scoop), `play`, `msstore`. Bản chạy từ
/// thư mục Scoop: lõi tự đọc kênh `scoop` của bản kê (ADR-0011 mục 2.2).
const appChannel = String.fromEnvironment('TMY_CHANNEL', defaultValue: 'github');
