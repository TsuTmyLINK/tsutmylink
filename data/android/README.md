# Vân tay chứng thư ký Android (CÔNG KHAI)

ADR-0012 mục 2.6 + 6. Mỗi tệp một dòng: SHA-256 (hex thường) của chứng thư ký - không phải bí mật.

- `apk-signing-cert.sha256` - khoá APK kênh GitHub (`tmylink-apk-2026`). `release.yml` đối chiếu APK đã ký với vân tay này
  (`apksigner verify --print-certs`); thiếu tệp hoặc lệch ⇒ không có Release Android.
- `upload-signing-cert.sha256` - khoá upload Google Play (Phase `⏰ Play Console`). Chưa có ⇒ bỏ AAB.

Tạo bằng `./scripts/tao-keystore-android.sh apk|upload` (chủ dự án). Không sửa tay: đổi vân tay = đổi khoá ký = người dùng
không cập nhật được (D-06, `SECURITY_BASELINE` 12.3 ý 4).
