-- Ngừng sử dụng một đơn vị (docs/PLAN.md N1-N2). `ngung_luc`: lúc ngừng, kho đơn vị giữ cùng giá trị. `xoa_luc`: đã bắt đầu xoá, không mở lại được nữa.
-- `xoa_xong_luc`: tệp, dữ liệu và tên đơn vị đã xoá; dòng còn lại để máy lâu không mở vẫn nhận lệnh xoá bản đệm.
ALTER TABLE don_vi ADD COLUMN ngung_luc INTEGER;
ALTER TABLE don_vi ADD COLUMN xoa_luc INTEGER;
ALTER TABLE don_vi ADD COLUMN xoa_xong_luc INTEGER;
