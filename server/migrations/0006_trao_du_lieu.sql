-- Người vận hành xác nhận đã trao bản xuất dữ liệu cho đơn vị đã ngừng (thoả thuận Điều 5). Chưa xác nhận thì máy chủ không tự xoá dù quá 90 ngày.
ALTER TABLE don_vi ADD COLUMN trao_luc INTEGER;
