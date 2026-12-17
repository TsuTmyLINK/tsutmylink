# PHIẾU BÀN GIAO - QT3: PR3a xong, việc kế PR3b rồi PR3c

- **Mã phiếu**: BG-0014
- **Từ**: `agent-tsutmylink` - **Đến**: phiên sau của `agent-tsutmylink`
- **Thời điểm**: 17/12/2026
- **Trạng thái**: MỞ

## 1. Đã xong

PR3a (#107, đã gộp): `admin/ky/dinh-dang.ts` (JSON chuẩn hoá, ký, `docSoDaKy`), khung Worker ký `admin/ky/` (503, không route), `crates/tmylink-core/src/directory.rs`,
vector chung `crates/tmylink-core/tests/danh-ba-ky-vectors.json` (sinh bằng `GHI_VECTOR=1 npx vitest run test/ky.test.ts`), bước dry-run trong `admin.yml`. Rà opus: ĐẠT CÓ GÓP Ý, A-F và H đã sửa.

## 2. Việc kế

Theo kế hoạch "Thiết kế chính" (BG-0013 mục 2 + kế hoạch QT3 PR3): PR3b (API phát hành, luật hai người, đóng băng, migration 0004, `ky/index.ts` đọc D1 + ghi R2), PR3c (R2, khoá thử, runbook khoá).

## 3. Lưu ý bắt buộc cho PR3b/PR3c/QT4

- `docSoDaKy` trả `null` = CÓ tệp trên R2 nhưng không kiểm được ⇒ HUỶ lượt phát (đóng khi lỗi), không coi là "chưa có bản"/số 0. Chưa có tệp ⇒ người gọi tự phân biệt trước.
- Khoá công khai nhập cho `docSoDaKy` gồm cả khoá đang dùng và dự phòng.
- (G) `directory::verify` nhận tập khoá bất kỳ: khi ghim khoá thật (PR3c/QT4) thêm hằng hoặc newtype riêng cho khoá danh bạ, không dùng `keys::PRODUCTION`/`UPDATER`.
- (I, QT4) tầng tải tự giới hạn byte lúc đọc luồng; "số bằng mà khác nội dung ⇒ bỏ" so toàn bộ byte (hàm không trả băm).
- `dungJson` chỉ nhận khoá khớp `^[a-z][a-z0-9_]*$` và object thuần: dữ liệu nháp từ D1 phải qua đúng hình dạng này.
- Lệnh shell chứa chuỗi giống glob (dấu sao đôi, ngoặc vuông ba chấm) bị hook `quyen-guard` chặn: ghi tệp bằng Write/Edit.

## 4. Kết quả xử lý

(điền khi xong)
