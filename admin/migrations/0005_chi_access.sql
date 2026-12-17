-- 0005: xác thực chỉ bằng Cloudflare Access (QT2b, ADR-0020, ADR-0037 mục 2.3.1 L3-A/L6-A) - bước KHÔNG phá huỷ.
-- CI áp migration TRƯỚC khi deploy Worker mới, nên bước này chỉ thêm, không gỡ gì: Worker cũ (passkey) vẫn chạy đúng trong khoảng giữa hai
-- bước, và quay lui bản cũ vẫn được. Gỡ bảng `passkey`, `loi_moi`, `phien`, `thu_thach` để ở migration sau (0006, PR riêng) khi production
-- đã chạy ổn bản QT2b và đã sao lưu D1 (runbook QUAN-TRI-HA-TANG.md). Mã QT2b không đọc/ghi các bảng đó nữa.
-- Tài khoản `cho_kich_hoat` (mời từ trước, chưa kích hoạt) KHÔNG tự kích hoạt: vẫn bị từ chối tới khi quản trị viên mở khoá (có kiểm toán).

-- Lần cuối tài khoản vào trang (màn "Phiên Access"); ghi tối đa mỗi phút một lần (worker/danh-tinh.ts).
ALTER TABLE tai_khoan ADD COLUMN thay_luc TEXT;

-- Vân tay đích của đề nghị lúc tạo (vai trò|trạng thái|xoá|email): người duyệt ký lên nó, duyệt/thực hiện đòi đích còn y nguyên (rà opus QT2b C1).
-- Đề nghị cũ (NULL) không duyệt/thực hiện được nữa - tạo lại.
ALTER TABLE de_nghi ADD COLUMN van_tay_dich TEXT;
