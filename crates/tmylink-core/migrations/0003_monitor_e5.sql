-- Lược đồ v3 - giám sát theo ADR-0007 (ngoại lệ E5). KHÔNG sửa sau khi phát hành.

-- Quyền kiểm địa chỉ trong mạng nội bộ do gói ĐÃ KÝ khai (mảng JSON chuỗi đã kiểm: tên máy chủ hoặc dải <= /24, /64,
-- tối đa 16 mục) + người dùng đã xác nhận ở màn đối chiếu gói chưa (0/1). Riêng thiết bị - KHÔNG đồng bộ.
ALTER TABLE packs ADD COLUMN private_targets TEXT NOT NULL DEFAULT '[]';
ALTER TABLE packs ADD COLUMN private_ok INTEGER NOT NULL DEFAULT 0 CHECK (private_ok IN (0, 1));
