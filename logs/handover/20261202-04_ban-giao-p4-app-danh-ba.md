# Phiếu bàn giao 20261202-04 - P4 app Flutter: khung, giao diện, danh bạ

- **Từ**: agent-tsutmylink (phiên P4 + phiên tiếp sau khi bị tắt đột ngột) · **Tới**: phiên kế (**P1** - đã có quyền Admin)
- **Ngày**: 02/12/2026 · **Nhánh máy**: `phase-p4/app-danh-ba` (tách từ `phase-p3/goi-giam-sat`, CHƯA push)

## 1. Đã làm

- `crates/tmylink-ffi` (gói `tmylink_ffi`): lớp mỏng frb 2.13.0 - `DirectoryHandle` (mở/tạo CSDL, nhóm, hệ thống, tìm có
  tô sáng UTF-16, ghim, kiểm/cài/gỡ gói), PIN Argon2id, `ApiError { code, detail }` mã ổn định. `scripts/gen-bridge.sh`.
- `apps/tmylink`: Flutter 3.47.8, `tsumind_ui`, phông Inter/Exo 2, token sinh (`tool/gen_tokens.dart`), ARB `vi`/`en`
  + cổng chuỗi cứng (`test/l10n_test.dart`); điều hướng thích ứng (< 600 thanh dưới, 600-1023 ngăn gọn, >= 1024 ngăn mở);
  `Ctrl+K` bảng lệnh; Danh bạ (nhóm, tìm, ghim, mở bằng trình duyệt hệ điều hành qua `safeHttpsUri`); nhập gói `.tmypack`
  (gõ lại vân tay lần cài đầu); khoá app (PIN + `local_auth` Windows Hello/sinh trắc; tắt khoá/đổi PIN đòi PIN hiện tại;
  5 lần sai ⇒ chờ tăng dần tới 1 giờ); cài đặt giao diện/ngôn ngữ.
- Android: `allowBackup=false` + `data_extraction_rules.xml` loại mọi miền; định danh `com.tsumind.tmylink`.
- CI `.github/workflows/flutter.yml` (action ghim SHA): job Linux (analyze, test, golden, cầu nối thật) + job `windows`
  (build release + chạy thử 25 s) - **chưa chạy lần nào** (chưa push).
- Tài liệu: ADR-0006, THREAT_MODEL bản 4 (T1/T2/T8 cập nhật, thêm T19), ARCHITECTURE mục 3c, AGENTS B.4/B.5.
- Ngoại lệ cổng một cổng đăng nhập: `.central-login-allow` (ô PIN cục bộ, không phải đăng nhập) - **tệp cổng, chủ dự án duyệt ở PR**.

## 2. Kết quả cổng (ở máy)

| Cổng | Kết quả |
| --- | --- |
| `cargo fmt --check` · `cargo clippy --workspace --all-targets -D warnings` | sạch |
| `cargo test --workspace` | 96 test xanh (+1 ngân sách `--ignored`) |
| `cargo deny check` | sạch |
| `flutter analyze` · `dart format --set-exit-if-changed` | sạch |
| `flutter test` (gồm golden 360/768/1366/1920, chống tràn 320 và 3840, cầu nối Rust thật) | 43 test xanh |
| `./scripts/check-standards.sh` | đạt (4 lưu ý cũ: en-dash `index.html` trang cũ, ngày ISO trong `.standards`) |

## 3. Việc còn lại của P4

- [ ] Build Windows trên runner `windows` của CI: chạy lần đầu khi push ở P1. Đỏ ⇒ sửa trên nhánh P4 trước khi gộp.

## 4. Việc tiếp theo - P1

1. **Quyền**: kiểm 02/12 phiên này - `b4djl1h` (login thật `tsudev-tsudev`) đã có `admin: true` trên `Tmy156/LINK`, không
   còn lời mời treo (lời mời đã được chấp nhận). ⇒ P1 làm được.
2. Thứ tự push đề xuất: `phase-p0/khoi-tao` → PR vào `main`; sau đó P2, P3, P4 (mỗi nhánh một PR, nhánh nối tiếp nhau).
   Check bắt buộc: `rust`, `fuzz` (PR), `flutter`, `windows`.
3. Gỡ link trang tính + Zalo khỏi trang công khai **vẫn chờ chủ dự án đồng ý (O2)**; không tự gỡ.

## 5. Bẫy / lưu ý

- `cargo build -p tmylink_ffi` phải chạy trước `flutter test` (test cầu nối nạp thư viện thật).
- Sửa `crates/tmylink-ffi/src/api` ⇒ `./scripts/gen-bridge.sh` (frb 2.13.0 ghim; `frb_version_test.dart` chặn lệch).
- Golden đổi có chủ đích ⇒ `flutter test --update-goldens` và soát ảnh trong `test/goldens/`.
- Android tạo thư mục `android/.kotlin/` khi dựng - đã thêm vào `.gitignore`.
- Máy agent (WSL) không dựng được Windows - chỉ kiểm ở CI.
