# Đối chiếu OWASP MASVS L2 - Tsu Tmy LINK trên Android

> Lập 08/12/2026 (P9 M6) theo mã trên `main` sau PR #43; rà lại 09/12/2026 (P11 M3: PLATFORM-3, RESILIENCE). Bản: OWASP MASVS v2 (nhóm STORAGE, CRYPTO, AUTH, NETWORK, PLATFORM, CODE,
> PRIVACY; RESILIENCE là hồ sơ R, ngoài L2 - ghi để tham khảo). Mỗi dòng chỉ ra **mã thật** làm bằng chứng; điều chưa làm ghi rõ
> **CHƯA ĐẠT** kèm Phase xử lý. Rà lại toàn bộ ở P11 (gia cố bảo mật) và trước v1.0.0 (P12, kiểm trên máy thật qua `adb`).
> Mối đe doạ tương ứng: `docs/THREAT_MODEL.md`.

Phạm vi: APK kênh `github` và AAB kênh `play` (ADR-0012), minSdk 26 (Android 8.0), targetSdk theo Flutter ghim. App không có tài
khoản, không máy chủ nhận dữ liệu (ADR-0008 bộ quy ước) ⇒ các yêu cầu về phiên đăng nhập từ xa không áp dụng.

## Tóm tắt

| Nhóm | Kết quả | Việc còn lại |
| --- | --- | --- |
| STORAGE | Đạt | - |
| CRYPTO | Đạt | - |
| AUTH | Đạt (chỉ xác thực cục bộ) | - |
| NETWORK | Đạt | - |
| PLATFORM | Đạt | - |
| CODE | Đạt | Kiểm lại targetSdk theo hạn Play ngày gửi (Phase `⏰ Play Console`) |
| PRIVACY | Đạt | - |
| RESILIENCE (ngoài L2) | Một phần | Tự kiểm chữ ký: có cho kênh `github` (P11); kênh `play` chờ vân tay Play App Signing |

## MASVS-STORAGE

| Mã | Yêu cầu | Bằng chứng | Kết quả |
| --- | --- | --- | --- |
| STORAGE-1 | Lưu dữ liệu nhạy cảm an toàn | CSDL SQLCipher v4 (lõi Rust `tmylink-core`, test `store_encryption`); khoá 256 bit ngẫu nhiên trong `flutter_secure_storage` (Android Keystore) trước khi tạo CSDL (ADR-0006); danh sách thiết bị TsuLink mã hoá bằng khoá kho đồng bộ trong kho bí mật (ADR-0008 mục 6, HD-0020); nháp cập nhật chỉ trong bảng `meta` mã hoá (T26) | Đạt |
| STORAGE-2 | Chống rò dữ liệu nhạy cảm | `allowBackup="false"`, `fullBackupContent="false"`, `data_extraction_rules.xml` loại mọi miền cả sao lưu đám mây lẫn chuyển máy (`android/app/src/main/AndroidManifest.xml`, cả `src/github`); không `print`/`debugPrint` trong `lib/` (kiểm 08/12: 0 dòng); thông báo chỉ số đếm, `visibility: private` (T20); xuất tệp qua SAF `ACTION_CREATE_DOCUMENT`, không quyền bộ nhớ; tệp cập nhật chỉ trong `cacheDir/update` (đường dẫn chuẩn hoá trước khi cài) | Đạt |

## MASVS-CRYPTO

| Mã | Yêu cầu | Bằng chứng | Kết quả |
| --- | --- | --- | --- |
| CRYPTO-1 | Mật mã mạnh, hiện hành | SQLCipher v4 (AES-256-CBC + HMAC-SHA512); `.tsubak` XChaCha20-Poly1305 + Argon2id 64 MiB/3 lượt (ADR-0010); PIN băm Argon2id 19 MiB/2 lượt trong lõi Rust (`crates/tmylink-ffi/src/api/pin.rs`, Dart gọi qua `app_lock.dart`); bản kê + mô tả gói Ed25519 `verify_strict` (T25); mTLS TsuLink (rustls). Mọi thuật toán dùng thư viện đã kiểm định (Rust; SQLCipher qua SQLite3MC là C), không tự viết | Đạt |
| CRYPTO-2 | Quản lý khoá đúng | Khoá CSDL, khoá kho đồng bộ, danh tính thiết bị chỉ trong Android Keystore (qua `flutter_secure_storage`), không xuất ra tệp; khoá công khai bản kê ghim lúc dựng (không tải JWKS); khoá ký APK `tmylink-apk-2026` chỉ ở Environment `release`, mã dựng (Gradle, plugin) không thấy khoá - ký lại bằng `apksigner` ở job `ky-cap-nhat` rồi đối chiếu vân tay ghim `data/android/apk-signing-cert.sha256` (ADR-0012 mục 2.6) | Đạt |

## MASVS-AUTH

| Mã | Yêu cầu | Bằng chứng | Kết quả |
| --- | --- | --- | --- |
| AUTH-1 | Giao thức xác thực từ xa an toàn | Không có tài khoản/máy chủ (ADR-0008). Ghép đôi thiết bị: QR + so mã số, mTLS hai chiều với vân tay đã ghép (ADR-0009, tsulink) | Không áp dụng / Đạt cho ghép đôi |
| AUTH-2 | Xác thực cục bộ an toàn | PIN do người dùng đặt, bộ kiểm Argon2id trong kho bí mật; khoá tạm sau nhiều lần sai (`PinLockedOut`); sinh trắc học `local_auth` chỉ mở khoá app, không thay PIN; khoá lại khi ở nền > 1 phút (`backgroundGrace`); màn đồng bộ đóng cổng khi app khoá (T23) | Đạt |
| AUTH-3 | Xác thực thêm cho thao tác nhạy cảm | Đổi/tắt PIN yêu cầu PIN hiện tại; khôi phục `.tsubak` cần mật khẩu sao lưu; xoá danh sách thiết bị đã ghép có hộp xác nhận | Đạt |

## MASVS-NETWORK

| Mã | Yêu cầu | Bằng chứng | Kết quả |
| --- | --- | --- | --- |
| NETWORK-1 | Kết nối an toàn | Chỉ lõi Rust gọi mạng (`network-egress.json`, cổng `check-network-egress.sh`): `https` + rustls; Android dùng kho gốc Mozilla `webpki-root-certs` (ADR-0007 mục 9); giám sát chỉ `HEAD`, chặn loopback/link-local/IP riêng trừ khi gói đã ký khai (T6); không `usesCleartextTraffic` (mặc định tắt từ targetSdk 28); LAN chỉ mTLS | Đạt |
| NETWORK-2 | Ghim danh tính khi cần | Bản kê/mô tả gói: ghim khoá ký Ed25519 (nội dung tự xác thực, không phụ thuộc TLS); TsuLink: ghim vân tay thiết bị lúc ghép đôi; APK cập nhật: so chứng thư ký với app đang chạy (`UpdateRules.sameSigners`). Giám sát tới hệ thống của đơn vị: không ghim (địa chỉ do người dùng/gói chọn) - có chủ đích | Đạt |

## MASVS-PLATFORM

| Mã | Yêu cầu | Bằng chứng | Kết quả |
| --- | --- | --- | --- |
| PLATFORM-1 | IPC an toàn | Thành phần do app khai: chỉ `MainActivity` `exported="true"` (launcher, không intent-filter dữ liệu, không deep link), mọi receiver `exported="false"` (`InstallResultReceiver`, `PackageReplacedReceiver`, receiver nhắc việc), activity trung chuyển `InstallResultActivity` cũng vậy; thành phần thư viện xuất ra trong manifest gộp (`SystemJobService` của WorkManager, `DiagnosticsReceiver`, `ProfileInstallReceiver`) đều đòi quyền hệ thống `BIND_JOB_SERVICE`/`DUMP` (rà 08/12); `PendingIntent` cài đặt gắn `setPackage` và tên lớp tường minh (cho phép mở activity phía bên tạo chỉ để hiện màn xác nhận cài, LO-0041), `PendingIntent` của thông báo "Đã cập nhật" bất biến (`FLAG_IMMUTABLE`); không `ContentProvider` xuất ra; `<queries>` chỉ `https` VIEW + Custom Tabs + PROCESS_TEXT. Kênh MethodChannel nội bộ (`com.tsumind.tmylink/*`) không mở ra app khác | Đạt |
| PLATFORM-2 | WebView an toàn | Không dùng WebView (mở hệ thống bằng trình duyệt của máy / Custom Tabs, chỉ `https`) | Không áp dụng |
| PLATFORM-3 | Giao diện không làm lộ dữ liệu | Khoá app khi mở và khi quay lại sau > 1 phút ở nền; thông báo chỉ số đếm; `FLAG_SECURE` BẬT mặc định ngay ở `onCreate` (`GuardBridge.kt`, P11 - chủ dự án chốt 09/12/2026): chặn chụp/ghi màn hình, che ảnh danh sách app gần đây. Người dùng cho phép chụp ở Cài đặt qua hộp cảnh báo + PIN hiện tại khi có khoá app (`device_guard_test.dart`) | Đạt |

## MASVS-CODE

| Mã | Yêu cầu | Bằng chứng | Kết quả |
| --- | --- | --- | --- |
| CODE-1 | Nền tảng cập nhật | minSdk 26; targetSdk theo Flutter ghim (36 khi đối chiếu 06/12) | Đạt (kiểm lại ngày gửi Play) |
| CODE-2 | Cơ chế bắt buộc cập nhật | Cổng phiên bản có chữ ký + modal khoá (`APP_INTEGRITY.md` 2, test `update_gate_test.dart`); cập nhật một chạm: `github` qua `PackageInstaller` (so tên gói, `versionCode` lớn hơn, cùng chứng thư - `UpdateRules`, test JVM `UpdateRulesTest`), `play` qua In-App Updates `IMMEDIATE` (ADR-0012) | Đạt |
| CODE-3 | Chỉ thành phần không lỗ hổng đã biết | Phụ thuộc ghim (Cargo.lock, pubspec.lock, Gradle phiên bản cố định); `cargo deny`/quét trong `rust.yml`; Dependabot; lõi Rust an toàn bộ nhớ, không C/C++ mới | Đạt |
| CODE-4 | Kiểm mọi đầu vào không tin cậy | Lõi Rust kiểm gói `.tmypack` (Ed25519), CSV/XLSX (T21), `.tsubak` (T24), bản kê (T25), QR (`rqrr`, kiểm kích thước, T23), bản ghi đồng bộ (T22); fuzz `table_read`, `backup_parse`, `manifest_verify` | Đạt |

## MASVS-PRIVACY

| Mã | Yêu cầu | Bằng chứng | Kết quả |
| --- | --- | --- | --- |
| PRIVACY-1 | Tối thiểu quyền + truy cập dữ liệu | Quyền theo kênh ở `docs/store/google-play.md` mục 1a; `CAMERA` chỉ khi bấm quét (có giải thích trước), `POST_NOTIFICATIONS` tắt mặc định; gỡ `RECORD_AUDIO`, quyền bộ nhớ, `FOREGROUND_SERVICE*`; `REQUEST_INSTALL_PACKAGES` chỉ bản `github` | Đạt |
| PRIVACY-2 | Không định danh/theo dõi | Không tài khoản, không ID quảng cáo, không telemetry/báo lỗi qua mạng, không SDK bên thứ ba có mạng (bản `play` chỉ thêm `app-update` của Google cho In-App Updates); header bản kê chỉ tên app/phiên bản/kênh/nền tảng | Đạt |
| PRIVACY-3 | Minh bạch | Trang `privacy` + `bao-mat` của website, hộp giải thích trước mỗi quyền nhạy cảm | Đạt |
| PRIVACY-4 | Người dùng kiểm soát dữ liệu | Xuất CSV/XLSX, `.tsubak`, xoá bằng gỡ app; giám sát tắt mặc định, tắt được từng hệ thống | Đạt |

## MASVS-RESILIENCE (hồ sơ R - ngoài L2, tham khảo)

- Có: R8 thu gọn + `shrinkResources` (dự án OPEN ⇒ không làm rối thêm, `APP_INTEGRITY.md` 5.2); gói ký v2+ bằng khoá ghim, CI đối chiếu vân
  tay; chứng thực nguồn gốc bản dựng (`gh attestation`).
- Có (P11): app tự so chứng thư ký hiện hành với vân tay ghim lúc dựng, khác ⇒ modal "Phiên bản không chính thức" (`APP_INTEGRITY.md`
  2.3, THREAT_MODEL T29; `GuardRules.kt` + test JVM). Kênh `play` để trống vân tay tới Phase `⏰ Play Console` (thêm vân tay Play App
  Signing) ⇒ không kiểm, không khoá nhầm. Không chống gỡ lỗi/root (không cần cho L2; không Play
  Integrity - ADR-0008 2.2/2.5).
