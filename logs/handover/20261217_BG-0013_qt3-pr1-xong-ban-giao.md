# PHIẾU BÀN GIAO - QT3: PR1 xong, việc kế PR2 rồi PR3

- **Mã phiếu**: BG-0013
- **Từ**: `agent-tsutmylink` - **Đến**: phiên sau của `agent-tsutmylink`
- **Thời điểm**: 17/12/2026
- **Trạng thái**: MỞ

## 1. Đã xong

PR1 (#104, đã gộp): `crates/tmylink-url` (bộ kiểm liên kết, mức công khai `check_publishable`), `crates/tmylink-url-wasm`,
`admin/worker/kiem-url.ts` (`taoBoKiemUrl(module)`), `admin/scripts/dung-wasm.mjs`, test vector chung Rust/TS/Dart, fuzz `url_check`.

## 2. Việc kế (phương án QT3 chủ dự án đã duyệt 17/12, không cần lập lại)

- [ ] **PR2 - dữ liệu, API soạn nháp, giao diện**:
  - `admin/openapi.yaml` viết trước.
  - Migration `0003_danh_ba.sql`: `dm_nhom`, `dm_muc` (khoá ổn định, từ khoá, thứ tự, ẩn, xoá mềm), `dm_nguoi_sua`, `ban_phat`. Không cột giám sát/IP riêng.
  - Tách phần chung của `admin/worker/api.ts` (`ghi`, `raoChan`, `loi`, đọc đầu vào); đường mới ở `admin/worker/danh-ba/`; mọi ghi qua `ghi()`,
    ghi `dm_nguoi_sua` cùng lô. Cập nhật đối chiếu `SO_DUONG_API` với openapi.
  - `quyen.ts`: `danh_ba.xem` (4 vai trò), `danh_ba.sua` (chu, quan_tri, bien_tap) + test 403 từng cặp.
  - `admin/scripts/nhap-tu-goi.mjs`: SQL nhập một lần từ `packs/*.json`, giữ `key`, bỏ `monitor`, `monitor_hosts`, tên đơn vị, chỉ khi bảng trống.
  - `admin/web/danh-ba.ts`: nhóm, tìm không dấu, sửa trong hộp thoại, sắp thứ tự (kéo + nút lên/xuống), xem trước, khôi phục mục đã xoá.
- [ ] **PR3 - phát hành và ký**:
  - Worker ký `admin/ky/` không route, chỉ service binding; tự đọc D1 đối chiếu bản ghi duyệt, tự kiểm lược đồ/URL/512 KiB, số = max(D1, R2) + 1.
  - Tệp = 64 byte chữ ký + JSON `{san_pham, loai, dinh_dang, so, phat_luc, nhom, muc}`; R2 `v1/lich-su/<so>.bin` rồi `v1/danhba.bin` với `onlyIf` ETag.
  - Phát hành/khôi phục/đóng băng/trần tần suất theo ADR-0019 mục 2.3-2.4; test vector chữ ký Worker + Rust; ca hỏng.
  - Môi trường thử: R2 + `danhba-tmylink-thu.tsumind.com`, khoá thử qua stdin `wrangler secret put`; thiếu quyền ⇒ phiếu `XD`.
  - 👤 Khoá production (chính + dự phòng): agent viết script + runbook, chủ dự án tự chạy. Chưa có khoá ⇒ Worker ký từ chối phát hành.
- [ ] Nghiệm thu QT3 trên staging (cần 👤 đã tạo chủ đầu tiên + 2 passkey, runbook `QUAN-TRI-HA-TANG.md` mục 4); thử lượt 409 `xung-dot`.

## 3. Lưu ý

- `npm test` trong `admin/` tự dựng WASM (`pretest`), cần rustup + target `wasm32-unknown-unknown`; `worker/gen/` không vào git.
- Khi Worker import `gen/kiem-url.wasm`: job deploy đã có bước dựng; bước `wrangler deploy --dry-run` ở job `kiem` chạy sau `npm test` nên đã có tệp.
- Mức công khai chưa chặn hết tên miền trỏ về IP riêng: tồn đọng ở THREAT_MODEL T44.
- Commit sửa góp ý `f9efa2e` chưa qua rà độc lập lần hai; lượt rà opus của PR3 nên xem cả `crates/tmylink-url`.

## 4. Kết quả xử lý

PR2 XONG (nhánh `qt3/danh-ba-soan-nhap`, 102 test, rà opus ĐẠT CÓ GÓP Ý; đã sửa: URL cũ vào kiểm toán chỉ ghi tên miền, lỗi tải danh bạ không làm hỏng cả trang, trần dòng xoá mềm). Còn lại cho PR3:
- Lệnh nhập `nhap-tu-goi.mjs` không ghi `dm_nguoi_sua` (FK tới tai_khoan) ⇒ PR3 coi nháp chưa từng phát hành (`ban_phat` trống) là phải có người duyệt thứ hai, hoặc thêm cờ nháp-từ-lệnh-nhập.
- Worker ký kiểm lại cả bản phát bằng chính lõi Rust (NFC `Maybe`, ký tự bidi/độ rộng 0 còn lọt ở `hienThi`; lõi cũng chỉ chặn control).
- Bảng `ban_phat` đã có trong migration 0003; PR3 chỉ thêm logic.
