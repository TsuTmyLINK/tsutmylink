-- TT6 mốc B: tệp đính kèm (dong-bo.md mục 6), nội dung nằm TRONG kho mã hoá - không có bản rõ trên đĩa. Danh sách tệp của văn bản đi cùng
-- `ban_ghi` (`van_ban.tep[]`); hai bảng này chỉ giữ nội dung.

-- Tệp đã tải về hoặc vừa gửi xong. Dòng không còn được văn bản nào trong `ban_ghi` nhắc tới bị xoá trong CÙNG giao dịch áp thay đổi.
CREATE TABLE tep_dem (
  id TEXT PRIMARY KEY,
  van_ban TEXT NOT NULL,
  co INTEGER NOT NULL,
  sha256 TEXT NOT NULL,
  dung_luc INTEGER NOT NULL,
  than BLOB NOT NULL
) STRICT;

-- Tệp chờ gửi, theo `thu_tu`; tệp làm máy chủ lỗi nhiều lần (`lan_hong`) nhường tệp sau. `id` tạo MỘT lần khi người dùng chọn tệp: gửi lại sau mất mạng không tạo tệp thứ hai.
CREATE TABLE tep_gui (
  thu_tu INTEGER PRIMARY KEY AUTOINCREMENT,
  id TEXT NOT NULL UNIQUE,
  van_ban TEXT NOT NULL,
  ten TEXT NOT NULL,
  mime TEXT NOT NULL,
  co INTEGER NOT NULL,
  sha256 TEXT NOT NULL,
  tao_luc INTEGER NOT NULL,
  ma_loi TEXT,
  lan_hong INTEGER NOT NULL DEFAULT 0,
  than BLOB NOT NULL
) STRICT;
