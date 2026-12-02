# ADR-0006 - App Flutter: cầu nối Rust, cất khoá CSDL, khoá app, mở URL, nhập gói

- **Trạng thái**: Chấp nhận - 02/12/2026 (P4)
- **Liên quan**: ADR-0001 (kiến trúc), ADR-0002 (mở bằng trình duyệt), ADR-0004 (kho mã hoá), ADR-0005 (gói ký)

## 1. Bối cảnh

P4 dựng app `apps/tmylink` (Windows + Android, GĐ1) trên lõi `tmylink-core`. Cần chốt: cách gọi lõi, nơi cất khoá
CSDL 256 bit, khoá app (PIN + sinh trắc), cách mở hệ thống, luồng nhập gói `.tmypack` có ghim khoá lần đầu (TOFU).

## 2. Quyết định

1. **Cầu nối**: flutter_rust_bridge **2.13.0** (ghim ở `scripts/gen-bridge.sh`, `pubspec.lock`, `Cargo.lock`; test
   `frb_version_test.dart` chặn lệch) + cargokit (`apps/tmylink/rust_builder`, chỉ android + windows). Crate
   `crates/tmylink-ffi` (tên gói `tmylink_ffi`) là lớp mỏng: `DirectoryHandle` mờ bọc `Mutex<Store>`, DTO phẳng, lỗi
   `ApiError { code, detail }` mang mã ổn định (`db.*`, `record.*`, `pack.*`, `pin.*`) để Dart ánh xạ sang chuỗi i18n;
   `detail` không chứa nội dung bản ghi. `#![forbid(unsafe_code)]` cho mọi mô-đun API (mã sinh `frb_generated` ngoại lệ).
   Vị trí tô sáng tìm kiếm trả theo **UTF-16** cho Dart.
2. **Khoá CSDL**: 32 byte sinh trong Rust (`getrandom`), cất base64 trong `flutter_secure_storage` (Android Keystore,
   Windows DPAPI theo người dùng) **trước khi** tạo CSDL ⇒ không có trạng thái "CSDL tồn tại mà khoá chưa cất". Mất khoá
   (cài lại hệ điều hành, xoá dữ liệu app) ⇒ app báo và cho **đặt lại** (xoá `tmylink.db` + `-wal/-shm/-journal` sau xác
   nhận) - không có cửa hậu khôi phục. Android: `allowBackup=false` + `data_extraction_rules` loại trừ mọi miền.
3. **Khoá app**: PIN 4-12 chữ số, bộ kiểm Argon2id (19 MiB, t=2, `pin1$salt$hash`) tính trong Rust, so hằng thời gian;
   5 lần sai đầu không chờ, sau đó 30 s nhân đôi, trần 1 giờ; bộ đếm + hạn chờ cất trong kho bảo mật (không trong
   SharedPreferences). **Trạng thái bật/tắt suy từ việc có bộ kiểm trong kho bảo mật** (fail-closed): xoá
   SharedPreferences không tắt được khoá. Sinh trắc (`local_auth`: Windows Hello / BiometricPrompt) chỉ là lối tắt khi
   đã có PIN; tắt khoá thì tắt luôn sinh trắc. Tự khoá khi app ở nền > 1 phút. Màn khoá phủ toàn bộ và chặn ngữ nghĩa
   (`ExcludeSemantics`) phần nội dung phía dưới.
4. **Mở hệ thống** (ADR-0002): chỉ `https`, có host, **không** `userinfo` (`safeHttpsUri`) - kiểm ở Dart ngay trước khi
   mở, ngoài kiểm của lõi lúc ghi. Android mở bằng Custom Tabs (`inAppBrowserView` - dùng phiên đăng nhập của trình
   duyệt mặc định), máy tính mở bằng trình duyệt mặc định (`externalApplication`). App không có WebView.
5. **Nhập gói**: chọn tệp (`file_selector`; Android không lọc đuôi vì trình chọn hệ thống không biết `.tmypack`) →
   kiểm ≤ 1 MiB trước khi đọc hết → `check_pack` (lõi kiểm chữ ký, hạn, serial) → hộp xem trước (đơn vị, số nhóm/hệ
   thống, hạn, trạng thái Lần đầu/Cập nhật/Không đổi). **Lần đầu** người dùng phải **gõ lại vân tay** 128 bit (bỏ qua
   gạch, khoảng trắng, hoa/thường) - lõi từ chối nếu không khớp, nên giao diện không tự điền hộ. Cập nhật (cùng khoá đã
   ghim) không hỏi lại.
6. **Giao diện**: token sinh từ `.standards/tokens/design-tokens.json` + `products/tsumind.json` (`tool/gen_tokens.dart`,
   CI kiểm diff); `tsumind_ui` v0.12.0 cho thanh/ngăn điều hướng + cặp `*Container`; phông Inter + Exo 2 (OFL, kèm
   giấy phép trong `assets/fonts/`). Chưa có định danh màu riêng `tmylink` trong bộ quy ước ⇒ dùng định danh TsuMIND
   (điểm lệch AGENTS.md B.4, đề xuất bổ sung qua phiếu bàn giao).

## 3. Phương án đã loại

- **Khoá CSDL dẫn xuất từ PIN**: PIN 4-12 số quá ít entropy cho khoá CSDL khi máy bị lấy (dò ngoại tuyến), và khoá app
  là tuỳ chọn. Kho khoá nền tảng cho khoá ngẫu nhiên 256 bit, PIN chỉ chặn người cầm máy đang mở phiên.
- **WebView trong app**: trái ADR-0002 (app không chạm phiên đăng nhập/cookie).
- **Cờ "đã bật khoá" trong SharedPreferences**: tệp thường, sửa/xoá được ⇒ tắt khoá mà không cần PIN.

## 4. Hệ quả

- Test widget dùng nền tảng giả (`test/support.dart`); `test/rust_bridge_test.dart` gọi thật `libtmylink_ffi` (CI đặt
  `TMYLINK_REQUIRE_FFI=1`). Golden ở 360/768/1366/1920 sinh bằng Flutter 3.47.8 (bản CI ghim).
- Windows build chỉ kiểm được trên runner Windows của CI (máy agent không có bộ dựng Windows).
- Rủi ro tồn đọng: Windows DPAPI theo người dùng không chống được mã độc chạy cùng tài khoản; khoá app không thay được
  khoá màn hình hệ điều hành (ghi ở `THREAT_MODEL.md` mục 4).
