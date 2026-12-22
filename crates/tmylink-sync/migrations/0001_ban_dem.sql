-- Bản đệm chế độ Đơn vị (TT3, ADR-0022): tệp SQLCipher RIÊNG, khác kho chế độ Trên máy - hai chế độ không lẫn dữ liệu.
-- Bản đệm = bản sao trạng thái máy chủ đã chiếu theo quyền + hàng đợi lệnh chưa gửi. KHÔNG áp lệnh lạc quan vào `ban_ghi`:
-- giao diện tự phủ lệnh đang chờ ("Chưa gửi") lên bản ghi.

CREATE TABLE meta (
  khoa TEXT PRIMARY KEY,
  gia_tri TEXT NOT NULL
) STRICT;

CREATE TABLE ban_ghi (
  kieu TEXT NOT NULL,
  id TEXT NOT NULL,
  version INTEGER NOT NULL,
  seq INTEGER NOT NULL,
  du_lieu TEXT NOT NULL,
  PRIMARY KEY (kieu, id)
) STRICT, WITHOUT ROWID;

-- Ảnh chụp đang tải dở: chỉ thay `ban_ghi` khi đủ trang cuối (một giao dịch) - mất mạng giữa chừng không để bản đệm nửa cũ nửa mới.
CREATE TABLE anh_tam (
  kieu TEXT NOT NULL,
  id TEXT NOT NULL,
  version INTEGER NOT NULL,
  seq INTEGER NOT NULL,
  du_lieu TEXT NOT NULL,
  PRIMARY KEY (kieu, id)
) STRICT, WITHOUT ROWID;

-- Hàng đợi lệnh bền, gửi theo `thu_tu`. `khoa` tạo MỘT lần khi người dùng thao tác; gửi lại luôn cùng `khoa` (máy chủ nhớ 7 ngày).
-- `da_gui` = đã từng rời máy (có thể đã áp dù chưa nhận trả lời) ⇒ không được gộp thêm dữ liệu vào lệnh đó nữa.
CREATE TABLE lenh_cho (
  thu_tu INTEGER PRIMARY KEY AUTOINCREMENT,
  khoa TEXT NOT NULL UNIQUE,
  loai TEXT NOT NULL,
  id TEXT,
  base_version INTEGER,
  du_lieu TEXT NOT NULL,
  tao_luc INTEGER NOT NULL,
  da_gui INTEGER NOT NULL DEFAULT 0
) STRICT;

-- Lệnh máy chủ từ chối (xung đột, không đủ quyền, ràng buộc) - giữ để người dùng xem lý do, thử lại hoặc bỏ.
CREATE TABLE lenh_loi (
  khoa TEXT PRIMARY KEY,
  loai TEXT NOT NULL,
  id TEXT,
  base_version INTEGER,
  du_lieu TEXT NOT NULL,
  tao_luc INTEGER NOT NULL,
  ma_loi TEXT NOT NULL,
  luc INTEGER NOT NULL
) STRICT;
