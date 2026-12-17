-- 0005: xác thực chỉ bằng Cloudflare Access (QT2b, ADR-0020, ADR-0037 mục 2.3.1 L3-A/L6-A).
-- TRƯỚC khi áp: (1) sao lưu D1 (`wrangler d1 export`, runbook QUAN-TRI-HA-TANG.md); (2) deploy Worker ký + Worker quản trị bản QT2b - bản cũ
-- còn truy vấn bảng `passkey` (SQL người phát hành) sẽ hỏng ngay khi bảng bị gỡ.
-- Kiểm toán cũ GIỮ NGUYÊN (chuỗi băm không đổi). Tài khoản `cho_kich_hoat` (mời từ trước, chưa kích hoạt) KHÔNG tự kích hoạt: vẫn bị từ chối
-- tới khi quản trị viên mở khoá (thao tác có kiểm toán). Cột `webauthn_id` giữ lại (NOT NULL UNIQUE, SQLite không gỡ được cột UNIQUE).

DROP TABLE IF EXISTS thu_thach;
DROP TABLE IF EXISTS phien;
DROP TABLE IF EXISTS loi_moi;
DROP TABLE IF EXISTS passkey;

-- Lần cuối tài khoản vào trang (màn "Phiên Access"); ghi tối đa mỗi phút một lần (worker/danh-tinh.ts).
ALTER TABLE tai_khoan ADD COLUMN thay_luc TEXT;
