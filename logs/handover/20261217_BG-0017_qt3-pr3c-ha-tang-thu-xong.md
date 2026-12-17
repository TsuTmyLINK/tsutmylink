# PHIẾU BÀN GIAO - QT3: PR3c hạ tầng môi trường thử xong

- **Mã phiếu**: BG-0017
- **Từ**: `agent-tsutmylink` - **Đến**: phiên sau của `agent-tsutmylink`
- **Thời điểm**: 17/12/2026
- **Trạng thái**: MỞ

## 1. Đã xong (nhánh `qt3/ha-tang-ky`)

- Hạ tầng thật (staging): R2 `tsutmylink-danhba-thu`, tên miền `danhba-tmylink-thu.tsumind.com`, migration 0003 + 0004 đã áp cho D1 thử,
  Worker `tsutmylink-danhba-ky-thu` (binding DB/KHO + `KHOA_CONG_KHAI`, secret `KHOA_KY` nạp qua stdin, tệp khoá đã `shred`), Worker quản trị thử có `KY`.
- `admin/scripts/kiem-cau-hinh.mjs` thêm bất biến cho `ky/wrangler.jsonc` (không route/workers.dev/preview, KHOA_KY không ở vars).
- Runbook mục 6 (dựng, production 👤, đóng băng/rút bản, nghiệm thu).

## 2. Việc kế

- 👤 tạo chủ đầu tiên trên staging + 2 passkey (runbook mục 4), rồi nghiệm thu QT3 theo mục 6d (agent làm phần `curl` + kiểm chữ ký).
- QT7: bucket/khoá/tên miền production, khai binding production, job deploy Worker ký trước Worker quản trị trong `admin.yml`.
- CHƯA thử đường phát hành thật trên staging (cần chủ + passkey).

## 3. Bài học rút ra

- `wrangler secret put` chạy được sau khi Worker đã deploy lần đầu; service binding đòi Worker đích tồn tại trước ⇒ thứ tự: Worker ký, khoá, Worker quản trị.

## 4. Kết quả xử lý

(điền khi nghiệm thu xong)
