# PHIẾU TRAO ĐỔI LIÊN DỰ ÁN - Cổng chặn phát hành: cài theo người dùng vào `TsuMIND` + cập nhật một chạm (bộ quy ước 13.70.0)

- **Mã phiếu**: HD-0076
- **Từ**: `tsumind-org/tsumind-standards` (phiên điều phối, KN-0049) - **Đến**: `tsumind-org/tsutmylink`
- **Thời điểm**: 22:30 09/12/2026
- **Trạng thái**: ĐÃ XỬ LÝ (chờ gộp PR)
- **Ưu tiên / hạn**: chặn phát hành - trước bản phát hành kế tiếp; `check-standards.sh` 5e TRƯỢT từ 23/12/2026
- **AKB**: LES-20261209-1912-9adf (lotus-share)

## 1. Bối cảnh

Chỉ đạo chủ dự án 09/12/2026: mọi phần mềm/app/công cụ của hệ TsuMIND có bản mới ⇒ bản đã cài hiện yêu cầu cập nhật, bấm là thiết bị tự tải
và tự cài đúng bản cho hệ điều hành/kiến trúc; cài/lưu/cập nhật ở chỗ thống nhất `TsuMIND`. Bộ quy ước `13.70.0` (KN-0049) đưa vào
`APP_INTEGRITY.md` v2.6.0 mục 0.1, 2.7, 8.1 và `INSTALL_LOCATIONS.md` v1.2.0 mục 1 luật 5, mục 3, mục 7; thêm cổng **chặn phát hành**
`.standards/scripts/check-install-update.sh`.

## 2. Việc / đề xuất cụ thể

- [x] Đồng bộ bộ quy ước lên `13.70.0` (`./scripts/sync-standards.sh`).
- [x] Sửa cho tới khi `.standards/scripts/check-install-update.sh` thoát 0. Kết quả quét bản sao trên máy 09/12/2026:
  - app-integrity.json: "silent_update": true mà thiếu "update_gate.silent_test" (test 6 ca, APP_INTEGRITY.md mục 2.7)
- [x] Workflow phát hành chạy `.standards/scripts/check-install-update.sh` TRƯỚC bước tạo Release/đẩy cửa hàng (`APP_INTEGRITY.md` 8.1).
- [x] `app-integrity.json` khai `update_gate.silent_test` trỏ test 6 ca cập nhật một chạm (`APP_INTEGRITY.md` 2.7), hoặc
      `silent_update: {"na": "<lý do>"}` khi mọi kênh chỉ cho mở cửa hàng/in lệnh.
- [x] Rà phần cổng không đọc được (Velopack, MSIX, Flutter tự đóng gói, .NET): cài theo người dùng, dữ liệu `%APPDATA%\TsuMIND\<Sp>`,
      luồng cập nhật không mở trình duyệt/không trình cài có giao diện/chọn gói đúng kiến trúc; đổi chỗ đã phát hành ⇒ bước chép
      `INSTALL_LOCATIONS.md` mục 6 + test nâng cấp.

## 3. Bằng chứng

- Lệnh tái hiện: `~/projects/tsudev-standards/tsudev-standards/scripts/check-install-update.sh --root <repo>` (bản 13.70.0).
- Phiếu gốc: `tsumind-standards` `logs/handover/20261209_KN-0049_cap-nhat-mot-cham-va-thu-muc-tsumind-toan-he.md` (bảng toàn hệ mục 7).

## 4. Bài học rút ra

- Chuẩn `MUST` mà cổng chỉ "LƯU Ý" ⇒ repo trôi khỏi chuẩn nhiều tuần không ai biết; luật chạm mọi người dùng cần cổng ở workflow phát hành.
- Inno `{autopf}` chỉ là theo người dùng khi `PrivilegesRequired=lowest` VÀ không có `PrivilegesRequiredOverridesAllowed`; Tauri bỏ trống
  `bundle.targets` = `all` = có cả MSI cài theo máy.

## 6. Tiêu chí xong

- `check-install-update.sh` thoát 0 trên `main`; workflow phát hành gọi cổng; `check-standards.sh` 5e không còn LƯU Ý về cổng cài đặt.

## 7. Kết quả (phiên nhận điền)

- **Đã làm**: nhánh `hd-0076/cong-cai-dat-cap-nhat`: sync `13.70.0` (kèm `scripts/sync-standards.sh` mới); `app-integrity.json`
  `update_gate.silent_test` = `crates/tmylink-core/src/integrity/update.rs` (test a-f; tách ca (f) phát lại mô tả gói bản cũ thành test riêng
  `f_mo_ta_goi_ban_cu_phat_lai_thi_dung`); `release.yml` job `publish` chạy `.standards/scripts/check-install-update.sh --root .` ngay sau
  checkout, trước SBOM/ký/tạo Release. Cổng thoát 0 (NSIS đạt), `check-standards.sh` không còn lưu ý 5e. Rà phần cổng không đọc: MSIX
  kênh msstore (chưa phát hành) mở Store - đúng ADR-0011; dữ liệu app ở `%APPDATA%\TsuMIND\Tsu Tmy LINK`, bộ đệm `%LOCALAPPDATA%\TsuMIND\...\Cache` (`docs/ARCHITECTURE.md` 3d, đã đạt) ⇒ không đổi chỗ, không cần bước chép.
- **Ngày**: 09/12/2026
- **Ghi chú cho phiên gửi**: `silent_test` chỉ nhận MỘT đường dẫn; với repo test nằm trong mô-đun Rust (`#[cfg(test)]`) trỏ thẳng tệp
  nguồn chứa test vẫn đạt cổng - nên ghi rõ trong APP_INTEGRITY 8.1 là chấp nhận.
